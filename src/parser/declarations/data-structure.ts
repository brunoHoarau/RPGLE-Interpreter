import { Token, TokenType, ASTNode, DataTypeNode, DsLike, DimNode, DataAreaInfo } from '../../types';
import { parseDtaara } from './dtaara';
import { byteLength } from '../../datatypes';
import { ParserState } from '../state';
import { unsupported } from '../constants';
import { rememberDateTime } from './variables';
import { parseDeclarationKeywords, parseDataType } from './keywords';
import { parseDim } from './dim';
import { isInfds, checkInfdsDeclaration, parseSpecialField, ordinaryInfdsField } from './infds';
import { checkPsdsDeclaration, parsePsdsKeyword, ordinaryPsdsField } from './psds';
import { parseLikeDs, parseLikeRec, parseExtname, rememberDsLike } from './ds-like';
import { GroupField, groupSize, likedsGroup, nestedGroup, placeGroup, rememberGroups } from './ds-nested';

export function parseDataStructure(p: ParserState): ASTNode {
  p.expect(TokenType.DCL_DS);
  const nameToken = p.expectName();
  const name = nameToken.value;
  p.readOnlyNames.delete(name.toLowerCase());
  p.arrayNames.delete(name.toLowerCase()); // une DS locale masque le tableau global homonyme
  const dimOut: { dim?: DimNode; template?: boolean } = {};
  const node = parseDsBody(p, nameToken, name, dimOut);
  if (dimOut.template) p.templateDs.add(name.toLowerCase());
  if (dimOut.dim) p.arrayNames.set(name.toLowerCase(), { auto: dimOut.dim.auto, ds: true });
  return dimOut.dim ? { ...node, dim: dimOut.dim } as ASTNode : node;
}

function parseDsBody(p: ParserState, nameToken: Token, name: string, dimOut: { dim?: DimNode; template?: boolean }): ASTNode {
  let isQualified = false;
  let psdsToken: Token | undefined;
  let like: DsLike | undefined;
  let inlineEnd = false;
  let inzLike: Token | undefined;
  let length: number | undefined;
  let lenToken: Token | undefined;
  let dtaara: DataAreaInfo | undefined;
  let based: string | undefined;
  const fields: any[] = [];
  const layout: { name: string; type: DataTypeNode; pos?: number; token: Token }[] = [];

  // 1. Options de la DS jusqu'au ';' : QUALIFIED, INZ, LIKEDS, LIKEREC et EXTNAME sont supportés
  while (!p.check(TokenType.SEMICOLON) && !p.isAtEnd()) {
    const token = p.peek();
    const word = token.type === TokenType.IDENTIFIER ? token.value.toLowerCase() : '';
    const next = p.peekNext();
    if (word === 'psds') {
      p.advance();
      psdsToken = token;
    } else if (word === 'dtaara') {
      p.advance();
      if (dtaara) throw new Error(`DTAARA indiqué deux fois sur la DS ${name.toUpperCase()} (ligne ${token.line})`);
      dtaara = parseDtaara(p, name, undefined, token);
    } else if (word === 'based' && next?.type === TokenType.LPAREN) {
      p.advance();
      p.advance();
      if (based) throw new Error(`BASED indiqué deux fois sur la DS ${name.toUpperCase()} (ligne ${token.line})`);
      based = p.expectName().value.toLowerCase();
      p.expect(TokenType.RPAREN);
    } else if (word === 'template' && next?.type !== TokenType.LPAREN) {
      p.advance();
      dimOut.template = true;
    } else if (word === 'qualified') {
      p.advance();
      isQualified = true;
    } else if (word === 'len' && next?.type === TokenType.LPAREN) {
      p.advance();
      lenToken = token;
      if (length !== undefined) throw new Error(`LEN indiqué deux fois sur la DS ${name.toUpperCase()} (ligne ${token.line})`);
      length = parseDsLength(p, token);
    } else if (word === 'dim' && next?.type === TokenType.LPAREN) {
      p.advance();
      if (dimOut.dim) throw new Error(`DIM indiqué deux fois sur la DS ${name.toUpperCase()} (ligne ${token.line})`);
      dimOut.dim = parseDim(p);
    } else if (word === 'inz' && next?.type !== TokenType.LPAREN) {
      p.advance(); // INZ seul : valeurs par défaut, déjà le comportement
    } else if (word === 'inz' && next?.type === TokenType.LPAREN && p.tokens[p.pos + 2]?.value.toLowerCase() === '*likeds'
               && p.tokens[p.pos + 3]?.type === TokenType.RPAREN) {
      p.pos += 4;
      inzLike = token;
    } else if ((word === 'likeds' || word === 'likerec' || word === 'extname') && next?.type === TokenType.LPAREN) {
      p.advance();
      const found = word === 'likeds' ? parseLikeDs(p, token) : word === 'likerec' ? parseLikeRec(p) : parseExtname(p);
      if (like) throw new Error(`${like.kind.toUpperCase()} et ${word.toUpperCase()} ne peuvent pas être combinés sur la DS ${name.toUpperCase()} (ligne ${token.line})`);
      like = found;
    } else if (token.type === TokenType.END_DS && like?.kind === 'extname') {
      p.advance(); // dcl-ds d extname('F') end-ds;
      inlineEnd = true;
    } else {
      throw unsupported(`Le mot-clé ${token.value.toUpperCase()} de DCL-DS`, token);
    }
  }
  p.expect(TokenType.SEMICOLON);
  if (dimOut.dim && !isQualified && (!like || like.kind === 'extname')) {
    throw new Error(`La DS ${name.toUpperCase()} déclarée avec DIM doit porter le mot-clé QUALIFIED (ligne ${p.tokens[p.pos - 1].line})`);
  }
  checkInfdsDeclaration(p, name, isQualified, nameToken);
  if (psdsToken) {
    if (like || dimOut.dim || length !== undefined || inzLike) throw unsupported('PSDS combinée à LIKEDS, LIKEREC, EXTNAME, DIM, LEN ou INZ(*LIKEDS)', psdsToken);
    checkPsdsDeclaration(p, psdsToken);
  }
  if (dtaara) checkDtaaraDs(p, name, dtaara, { like, dim: dimOut.dim, psds: psdsToken, token: nameToken });
  if (based && (like || psdsToken || dtaara || inzLike)) throw unsupported(`BASED combiné à LIKEDS, LIKEREC, EXTNAME, PSDS, DTAARA ou INZ(*LIKEDS) sur la DS ${name.toUpperCase()}`, nameToken);
  if (based && dimOut.dim?.auto) throw unsupported(`BASED avec DIM(*AUTO) sur la DS ${name.toUpperCase()} (les éléments d'un tableau dans le tas sont en nombre fixe)`, nameToken);
  if (length !== undefined && like) throw unsupported(`LEN(${length}) avec ${like.kind.toUpperCase()} sur la DS ${name.toUpperCase()} (la longueur vient du modèle)`, lenToken!);
  if (inzLike && like?.kind !== 'likeds') {
    throw new Error(`INZ(*LIKEDS) sans le mot-clé LIKEDS sur la DS ${name.toUpperCase()} (ligne ${inzLike.line})`);
  }

  if (like && like.kind !== 'extname') {
    // LIKEDS / LIKEREC : pas de sous-zones ni de END-DS ; toujours qualifiée
    if (inzLike) like.inzLike = true;
    rememberDsLike(p, name, like);
    return { type: 'DataStructure', name, isQualified: true, fields, like };
  }
  if (like) {
    // EXTNAME : sous-zones tirées de la table à l'exécution, donc aucune déclarée ici
    if (!inlineEnd) {
      if (!p.check(TokenType.END_DS)) throw unsupported('Sous-zones déclarées dans une DS EXTNAME', p.peek());
      p.advance();
      p.skipToSemicolon();
    }
    rememberDsLike(p, name, like);
    return { type: 'DataStructure', name, isQualified, fields, like };
  }

  // 2. Champs jusqu'à 'end-ds'
  let nextStart = 1;
  const cursors = new Map<string, number>();   // *NEXT : position relative suivante, par cible d'OVERLAY
  let overlaid = false;
  // Sous-zone imbriquée (DCL-DS ou LIKEDS) : champs aplatis « groupe.champ » à la suite des précédents
  const addGroup = (group: GroupField[], token: Token) => {
    if (!isQualified || psdsToken || isInfds(p, name)) throw new Error(`Une sous-zone DS imbriquée exige une DS parente QUALIFIED, hors PSDS et INFDS (DS ${name.toUpperCase()}, ligne ${token.line})`);
    for (const f of placeGroup(group, nextStart)) {
      fields.push({ name: f.name, dataType: f.dataType, initialValue: f.initialValue, start: f.start });
      rememberDateTime(p, `${name}.${f.name}`, f.dataType);
    }
    rememberGroups(p, name, group);
    nextStart += groupSize(group);
  };
  while (!p.check(TokenType.END_DS) && !p.isAtEnd()) {
    const fieldToken = p.peek();
    if (p.check(TokenType.DCL_DS)) { addGroup(nestedGroup(p), fieldToken); continue; }
    const fieldName = p.expectName().value;
    if (p.check(TokenType.IDENTIFIER) && /^likeds$/i.test(p.peek().value)) {
      const group = likedsGroup(p, fieldName);
      addGroup(group.map(f => ({ ...f, name: f.name })), fieldToken);
      continue;
    }
    const psdsKeyword = psdsToken ? parsePsdsKeyword(p) : undefined;
    const special = psdsKeyword ?? parseSpecialField(p, name);
    const fieldType = special ? special.type : parseDataType(p);
    rememberDateTime(p, `${name}.${fieldName}`, fieldType);
    if (!isQualified) rememberDateTime(p, fieldName, fieldType);
    const position: { pos?: number; overlay?: { target: string; pos?: number | '*next' } } = {};
    const initialValue = parseDeclarationKeywords(p, 'champ de DS', fieldType, position, fieldName);
    p.expect(TokenType.SEMICOLON);
    // Position de début (1-based) : POS explicite, sinon l'octet qui suit le champ précédent
    let start = position.pos ?? nextStart;
    if (position.overlay) {
      if (position.pos !== undefined) throw new Error(`POS et OVERLAY ne peuvent pas être combinés sur le champ ${fieldName.toUpperCase()} (ligne ${fieldToken.line})`);
      start = overlayStart(name, fieldName, fieldType, position.overlay, fields, cursors, fieldToken);
      overlaid = true;
      layout.push({ name: fieldName, type: fieldType, pos: start, token: fieldToken });
    } else if (overlaid && position.pos === undefined) {
      throw unsupported(`Champ ${fieldName.toUpperCase()} sans POS ni OVERLAY après une sous-zone OVERLAY : position ambiguë, indiquez POS`, fieldToken);
    }
    if (!position.overlay) layout.push({ name: fieldName, type: fieldType, pos: position.pos, token: fieldToken });
    let infds: string | undefined;
    let psds: string | undefined;
    if (psdsToken) {
      if (psdsKeyword) {
        if (position.pos !== undefined) throw unsupported(`POS(${position.pos}) sur un mot-clé spécial de la PSDS`, fieldToken);
        ({ start, special: psds } = { start: psdsKeyword.start, special: psdsKeyword.special });
      } else {
        ({ start, special: psds } = ordinaryPsdsField(fieldName, fieldType, position.pos, fieldToken));
      }
    } else if (special) {
      if (position.pos !== undefined && position.pos !== special.start) throw unsupported(`POS(${position.pos}) sur un mot-clé spécial de l'INFDS`, fieldToken);
      ({ start, special: infds } = { start: special.start, special: special.special });
    } else if (isInfds(p, name)) {
      ({ start, special: infds } = ordinaryInfdsField(fieldName, fieldType, position.pos, fieldToken, p.infdsWorkstn.has(name.toLowerCase())));
    }
    nextStart = start + byteLength(fieldType);
    fields.push({ name: fieldName, dataType: fieldType, initialValue, start, ...(infds ? { infds } : {}), ...(psds ? { psds } : {}) });
  }

  p.expect(TokenType.END_DS);
  p.skipToSemicolon(); // end-ds peut répéter le nom
  if (!isInfds(p, name) && !psdsToken) checkFieldLayout(p, layout, layout.every(f => f.type.typeName === 'char' && f.type.length !== undefined));

  const numeric = (t: string) => ['packed', 'zoned', 'int', 'uns', 'float', 'varchar'].includes(t);
  const dateLike = (t: string) => !dtaara && ['date', 'time', 'timestamp'].includes(t);   // octets *ISO dans le tas ; une data area n'en contient pas
  if ((dtaara || based) && !fields.every(f => (f.dataType.typeName === 'char' && f.dataType.length !== undefined) || numeric(f.dataType.typeName) || dateLike(f.dataType.typeName))) {
    throw unsupported(`${dtaara ? 'DTAARA' : 'BASED'} sur la DS ${name.toUpperCase()} : sous-zones autres que CHAR, VARCHAR, PACKED, ZONED, INT, UNS, FLOAT${dtaara ? '' : ', DATE, TIME, TIMESTAMP'} (non supportées)`, nameToken);
  }
  p.dsInfo.set(name.toLowerCase(), { fields: fields.map(field => ({ name: field.name, dataType: field.dataType, start: field.start })) });
  if (length !== undefined) checkDsLength(name, length, fields, lenToken!);
  return { type: 'DataStructure', name, isQualified, fields, ...(psdsToken ? { psds: true } : {}), ...(length !== undefined ? { length } : {}), ...(dtaara ? { dtaara } : {}), ...(based ? { based } : {}) };
}

// Les champs sont des valeurs indépendantes : un recouvrement d'octets (via POS) n'est fidèle que dans une DS texte
// (toutes les sous-zones CHAR : tampon unique, voir ds-text.ts)
export function checkFieldLayout(p: ParserState, layout: { name: string; type: DataTypeNode; pos?: number; token: Token }[], allowOverlap = false): void {
  if (!layout.some(f => f.pos !== undefined)) return;
  const placed: { name: string; start: number; end: number }[] = [];
  let nextByte = 1;
  let maxEnd = 0;
  for (const field of layout) {
    const type = field.type;
    if (type.length === undefined && ['char', 'varchar', 'zoned', 'packed'].includes(type.typeName)) {
      throw new Error(`Longueur manquante pour le champ ${field.name.toUpperCase()} (POS) à la ligne ${field.token.line}`);
    }
    if (type.typeName === 'varchar' && type.decimals !== undefined && type.decimals !== 2 && type.decimals !== 4) {
      throw unsupported(`VARCHAR(${type.length}:${type.decimals})`, field.token);
    }
    if (field.pos === undefined && nextByte !== maxEnd + 1) {
      throw unsupported(`Champ de DS sans POS après un POS en arrière (${field.name.toUpperCase()})`, field.token);
    }
    const start = field.pos ?? nextByte;
    const end = start + byteLength(type) - 1;
    const clash = placed.find(p => start <= p.end && p.start <= end);
    if (clash && !allowOverlap) throw unsupported(`Champs de DS qui se chevauchent (${clash.name.toUpperCase()} et ${field.name.toUpperCase()})`, field.token);
    placed.push({ name: field.name, start, end });
    nextByte = end + 1;
    maxEnd = Math.max(maxEnd, end);
  }
}

const MAX_DS_LENGTH = 16773104;

// LEN(n) : littéral entier ou constante nommée numérique, de 1 à 16773104
function parseDsLength(p: ParserState, keyword: Token): number {
  p.expect(TokenType.LPAREN);
  const token = p.advance();
  let text = token.value;
  if (token.type !== TokenType.NUMBER) {
    const constant = p.constants.get(token.value.toLowerCase());
    if (!constant) throw unsupported(`LEN(${token.value.toUpperCase()}) (variable)`, token);
    if (constant.valueType !== 'number') throw unsupported(`LEN(${token.value.toUpperCase()}) avec une constante qui n'est pas un littéral numérique`, token);
    text = String(constant.value);
  }
  p.expect(TokenType.RPAREN);
  const value = /^[0-9]+$/.test(text) ? parseInt(text) : NaN;
  if (!(value >= 1 && value <= MAX_DS_LENGTH)) {
    throw new Error(`LEN(${text}) invalide à la ligne ${keyword.line} : un entier compris entre 1 et ${MAX_DS_LENGTH} est attendu`);
  }
  return value;
}

// La longueur déclarée doit couvrir la fin de la dernière sous-zone (RNF3434) ; une DS sans sous-zone (tampon brut) n'est pas simulée
function checkDsLength(name: string, length: number, fields: { dataType: DataTypeNode; start?: number }[], token: Token): void {
  if (fields.length === 0) throw unsupported(`DS ${name.toUpperCase()} LEN(${length}) sans sous-zone (tampon brut)`, token);
  const end = Math.max(...fields.map(f => (f.start ?? 1) - 1 + byteLength(f.dataType)));
  if (length < end) {
    throw new Error(`RNF3434 : DS ${name.toUpperCase()} : longueur ${length} inférieure à la fin de la dernière sous-zone (fin ${end}) (ligne ${token.line})`);
  }
}

// Position de début (1-based) d'une sous-zone OVERLAY(cible {: pos | *NEXT}) : la cible est la DS elle-même (équivalent à POS)
// ou une sous-zone déclarée avant ; *NEXT suit un curseur par cible (après la dernière sous-zone qui l'a recouverte)
function overlayStart(dsName: string, fieldName: string, type: DataTypeNode, overlay: { target: string; pos?: number | '*next' },
                      fields: { name: string; dataType: DataTypeNode; start?: number }[], cursors: Map<string, number>, token: Token): number {
  const here = `champ ${fieldName.toUpperCase()} (ligne ${token.line})`;
  const onDs = overlay.target === dsName.toLowerCase();
  const target = onDs ? undefined : fields.find(f => f.name.toLowerCase() === overlay.target);
  if (!onDs && !target) {
    throw new Error(`OVERLAY(${overlay.target.toUpperCase()}) du ${here} : cible inconnue (sous-zone de la même DS déclarée avant, ou nom de la DS)`);
  }
  const base = target ? target.start ?? 1 : 1;
  const pos = overlay.pos === '*next' ? cursors.get(overlay.target) ?? 1 : overlay.pos ?? 1;
  const size = byteLength(type);
  if (target && pos + size - 1 > byteLength(target.dataType)) {
    throw new Error(`OVERLAY(${overlay.target.toUpperCase()} : ${pos}) du ${here} : la sous-zone (${size} octets) déborde de sa cible (${byteLength(target.dataType)} octets)`);
  }
  cursors.set(overlay.target, pos + size);
  return base + pos - 1;
}

// DTAARA : DS simple de la section principale (ni LIKEDS, EXTNAME, DIM ni PSDS)
function checkDtaaraDs(p: ParserState, name: string, dtaara: DataAreaInfo, o: { like?: DsLike; dim?: DimNode; psds?: Token; token: Token }): void {
  if (o.like || o.dim || o.psds) throw unsupported(`DTAARA combiné à LIKEDS, LIKEREC, EXTNAME, DIM ou PSDS sur la DS ${name.toUpperCase()}`, o.token);
  if (p.inProcedure) throw new Error(`DTAARA de ${name.toUpperCase()} : mot-clé permis seulement dans la section principale du source, pas dans une procédure`);
  p.dataAreas.set(name.toLowerCase(), dtaara);
}
