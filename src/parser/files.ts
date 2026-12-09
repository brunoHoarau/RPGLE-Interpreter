import { Token, TokenType, FileDeclarationNode } from '../types';
import { ParserState } from './state';
import { unsupported } from './constants';
import { parseCommitKeyword } from './statements/commitment';

// dcl-f nom [DISK] [USAGE(*INPUT)] [KEYED] [USROPN];
export function parseFileDeclaration(p: ParserState, local = false): FileDeclarationNode {
  const start = p.expect(TokenType.DCL_F);
  const nameToken = p.expectName();
  const key = nameToken.value.toUpperCase();
  if (p.fileNames.has(key)) throw new Error(`Fichier ${key} déjà déclaré (ligne ${nameToken.line})`);
  let keyed = false;
  let usropn = false;
  let usage: FileDeclarationNode['usage'] | undefined;
  let rename: FileDeclarationNode['rename'];
  let prefix: FileDeclarationNode['prefix'];
  let extfile: string | undefined;
  let extdesc: string | undefined;
  let extmbr: string | undefined;
  let extmbrVariable: string | undefined;
  let recordLength: number | undefined;
  let keyLength: number | undefined;
  let keyLoc: number | undefined;
  let workstn = false;
  let qualified = false;
  let template = false;
  let commit: FileDeclarationNode['commit'];
  let likefile: FileDeclarationNode | undefined;
  let indds: string | undefined;
  let infds: string | undefined;
  let indddsToken: Token | undefined;
  const sfile: NonNullable<FileDeclarationNode['sfile']> = [];
  let sfileToken: Token | undefined;
  const given = new Map<string, Token>();
  while (!p.check(TokenType.SEMICOLON) && !p.isAtEnd()) {
    const word = p.advance();
    const lower = word.value.toLowerCase();
    if (given.has(lower) && (lower === 'workstn' || lower === 'indds' || lower === 'infds')) {
      throw new Error(`${lower.toUpperCase()} en double sur le fichier ${key} (ligne ${word.line})`);
    }
    if (lower === 'disk' && given.has('workstn') || lower === 'workstn' && given.has('disk')) {
      throw new Error(`DISK et WORKSTN incompatibles sur le fichier ${key} (ligne ${word.line})`);
    }
    given.set(lower, word);
    if (lower === 'disk') {
      // périphérique par défaut ; DISK(*EXT) est équivalent
      if (p.check(TokenType.LPAREN)) {
        const { text, end } = p.parenText();
        if (p.tokens[end]?.type !== TokenType.RPAREN) throw unsupported(`DISK(${text.toUpperCase()}) de DCL-F`, word);
        if (text.toLowerCase() !== '*ext') recordLength = integerArgument(p, text, 'DISK', 1, 32766, word);
        p.pos = end + 1;
      }
    } else if (lower === 'keyed') {
      keyed = true;
      if (p.check(TokenType.LPAREN)) {
        const { text, end } = p.parenText();
        const m = /^[*]char:(.+)$/i.exec(text);
        if (!m || p.tokens[end]?.type !== TokenType.RPAREN) throw unsupported(`KEYED(${text.toUpperCase()}) de DCL-F : seul KEYED(*CHAR:longueur) est géré`, word);
        keyLength = integerArgument(p, m[1], 'KEYED(*CHAR:', 1, 32766, word);
        p.pos = end + 1;
      }
    } else if (lower === 'qualified') {
      qualified = true;
    } else if (lower === 'template') {
      template = true;
    } else if (lower === 'likefile') {
      likefile = parseLikefileModel(p);
    } else if (lower === 'usropn') {
      usropn = true;
    } else if (lower === 'usage') {
      usage = parseUsage(p, word);
    } else if (lower === 'rename') {
      p.expect(TokenType.LPAREN);
      const from = p.expectName();
      if (!p.check(TokenType.COLON)) throw new Error(`RENAME attend deux noms : format et nouveau nom (ligne ${word.line})`);
      p.advance();
      const to = p.expectName();
      p.expect(TokenType.RPAREN);
      rename = { from: from.value.toUpperCase(), to: to.value.toUpperCase() };
    } else if (lower === 'prefix') {
      p.expect(TokenType.LPAREN);
      const text = p.advance();
      if (text.type !== TokenType.IDENTIFIER && text.type !== TokenType.STRING) throw unsupported('PREFIX de DCL-F mal formé', text);
      // PREFIX('DS.') : zones placées dans une structure qualifiée
      if (text.value.includes('.') || p.check(TokenType.DOT)) {
        throw unsupported('PREFIX de DCL-F vers une structure qualifiée (avec un point)', text);
      }
      prefix = { text: text.value.toUpperCase() };
      if (p.check(TokenType.COLON)) {
        p.advance();
        const count = p.advance();
        if (count.type !== TokenType.NUMBER || !/^[0-9]+$/.test(count.value)) throw unsupported('PREFIX de DCL-F mal formé', count);
        prefix.count = parseInt(count.value);
      }
      p.expect(TokenType.RPAREN);
    } else if (lower === 'extfile' || lower === 'extdesc') {
      p.expect(TokenType.LPAREN);
      const value = p.advance();
      const isExtdescValue = value.type === TokenType.SPECIAL_VALUE && value.value.toLowerCase() === '*extdesc';
      if (value.type !== TokenType.STRING && !(lower === 'extfile' && isExtdescValue)) {
        throw unsupported(`${lower.toUpperCase()}(variable)`, value);
      }
      if (!p.check(TokenType.RPAREN)) throw unsupported(`${lower.toUpperCase()} de DCL-F mal formé`, p.peek());
      p.advance();
      // 'BIBLIOTHEQUE/TABLE' : seule la table compte. Entre apostrophes, le nom est sensible à la casse :
      // 'client' ne désigne pas l'objet CLIENT sur IBM i (les noms de tables.json sont en majuscules)
      const literal = value.value.trim();
      const parts = literal.split('/');
      if (!isExtdescValue && (parts.length > 2 || parts.some(part => part === ''))) {
        throw new Error(`${lower.toUpperCase()}('${literal}') du fichier ${key} : nom de fichier mal formé (ligne ${value.line})`);
      }
      if (!isExtdescValue && /[a-z]/.test(literal)) {
        throw new Error(`${lower.toUpperCase()}('${literal}') du fichier ${key} : entre apostrophes, le nom est sensible à la casse `
          + `et les noms d'objets IBM i sont en majuscules : écrivez '${literal.toUpperCase()}' (ligne ${value.line})`);
      }
      const name = isExtdescValue ? '*EXTDESC' : parts[parts.length - 1];
      if (lower === 'extfile') extfile = name; else extdesc = name;
    } else if (lower === 'extmbr') {
      p.expect(TokenType.LPAREN);
      const value = p.advance();
      if (value.type !== TokenType.STRING && value.type !== TokenType.IDENTIFIER) throw unsupported('EXTMBR de DCL-F mal formé', value);
      if (!p.check(TokenType.RPAREN)) throw unsupported('EXTMBR de DCL-F mal formé', p.peek());
      p.advance();
      if (value.type === TokenType.IDENTIFIER) { extmbrVariable = value.value.toUpperCase(); extmbr = undefined; continue; }
      extmbrVariable = undefined;
      const member = value.value.trim();
      if (member === '' || /[s/]/.test(member)) throw new Error(`EXTMBR('${member}') du fichier ${key} : nom de membre mal formé (ligne ${value.line})`);
      if (!member.startsWith('*') && /[a-z]/.test(member)) {
        throw new Error(`EXTMBR('${member}') du fichier ${key} : entre apostrophes, le nom est sensible à la casse et les noms de membres sont en majuscules : écrivez '${member.toUpperCase()}' (ligne ${value.line})`);
      }
      extmbr = member.startsWith('*') ? member.toUpperCase() : member;
    } else if (lower === 'workstn') {
      workstn = true;
    } else if (lower === 'indds') {
      p.expect(TokenType.LPAREN);
      indds = p.expectName().value.toUpperCase();
      indddsToken = word;
      p.expect(TokenType.RPAREN);
    } else if (lower === 'infds') {
      p.expect(TokenType.LPAREN);
      infds = p.expectName().value.toUpperCase();
      p.expect(TokenType.RPAREN);
      const owner = p.infdsNames.get(infds.toLowerCase());
      if (owner) throw unsupported(`INFDS ${infds} partagé entre les fichiers ${owner} et ${key}`, word);
    } else if (lower === 'sfile') {
      p.expect(TokenType.LPAREN);
      const format = p.expectName().value.toUpperCase();
      if (!p.check(TokenType.COLON)) throw new Error(`SFILE attend deux noms : format et variable de rang (ligne ${word.line})`);
      p.advance();
      const rrn = p.expectName().value.toUpperCase();
      p.expect(TokenType.RPAREN);
      if (sfile.some(e => e.format === format)) throw new Error(`SFILE(${format}) en double sur le fichier ${key} (ligne ${word.line})`);
      sfile.push({ format, rrn });
      sfileToken = word;
    } else if (lower === 'block') {
      // BLOCK(*YES|*NO) : blocage des enregistrements, sans effet visible ici (fichiers simulés) : contrôlé puis ignoré
      p.expect(TokenType.LPAREN);
      const value = p.advance();
      if (!['*yes', '*no'].includes(value.value.toLowerCase())) throw unsupported(`BLOCK(${value.value}) de DCL-F : *YES ou *NO attendu`, value);
      p.expect(TokenType.RPAREN);
    } else if (lower === 'keyloc') {
      const { text, end } = p.parenText();
      if (!p.check(TokenType.LPAREN) || p.tokens[end]?.type !== TokenType.RPAREN) throw new Error(`KEYLOC de DCL-F mal formé (ligne ${word.line})`);
      keyLoc = integerArgument(p, text, 'KEYLOC', 1, 32766, word);
      p.pos = end + 1;
    } else if (lower === 'commit') {
      commit = parseCommitKeyword(p, word);
    } else if (lower === 'printer' || lower === 'special') {
      throw unsupported(`DCL-F ${lower.toUpperCase()}`, word);
    } else {
      throw unsupported(`Le mot-clé ${word.value.toUpperCase()} de DCL-F`, word);
    }
  }
  checkProgramDescribed(p, key, extfile, { recordLength, keyLength, keyLoc, keyed }, given, workstn, start.line);
  if (local && workstn) throw unsupported('DCL-F WORKSTN dans une procédure', given.get('workstn')!);
  if (extfile === '*EXTDESC' && extdesc === undefined) {
    throw new Error(`EXTFILE(*EXTDESC) du fichier ${key} sans le mot-clé EXTDESC (ligne ${start.line})`);
  }
  if (indds !== undefined && !workstn) throw unsupported("INDDS sur un fichier qui n'est pas WORKSTN", indddsToken!);
  if (sfileToken && !workstn) throw new Error(`SFILE n'est permis que sur un fichier WORKSTN : fichier ${key} (ligne ${sfileToken.line})`);
  if (workstn) {
    if (usage?.update || usage?.delete) {
      throw new Error(`USAGE *UPDATE ou *DELETE impossible sur un fichier écran ${key} : *INPUT et *OUTPUT seulement (ligne ${given.get('usage')?.line ?? start.line})`);
    }
    for (const word of ['block', 'extmbr', 'keyed', 'extfile', 'extdesc', 'rename', 'prefix', 'usropn', 'qualified', 'template', 'likefile', 'commit']) {
      const token = given.get(word);
      if (token) throw unsupported(`${word.toUpperCase()} sur un fichier écran`, token);
    }
  }
  if (likefile) {
    // Règles IBM i de LIKEFILE : USAGE, KEYED, RENAME, PREFIX et EXTDESC sont imposés par le modèle ; QUALIFIED est implicite ;
    // EXTFILE est repris du modèle mais, absent ici, le fichier externe est celui du nom du fichier (jamais celui du modèle)
    for (const word of ['usage', 'keyed', 'rename', 'prefix', 'extdesc', 'qualified']) {
      const token = given.get(word);
      if (token) throw new Error(`${word.toUpperCase()} ne peut pas être précisé avec LIKEFILE(${likefile.name.toUpperCase()}) : `
        + `${word === 'qualified' ? 'le fichier est implicitement qualifié' : 'imposé par le modèle'} (ligne ${token.line})`);
    }
    keyed = likefile.keyed;
    usage = likefile.usage;
    extdesc = likefile.extdesc ?? likefile.name.toUpperCase();
    rename = likefile.rename;
    prefix = likefile.prefix;
    qualified = true;
    if (extmbr === undefined && extmbrVariable === undefined) { extmbr = likefile.extmbr; extmbrVariable = likefile.extmbrVariable; }   // hérité du modèle, surchargeable
  }
  if (extmbrVariable !== undefined && !usropn) throw unsupported(`EXTMBR(variable) exige USROPN : l'ouverture implicite évalue la variable avant le programme (fichier ${key})`, given.get('extmbr') ?? start);
  if (extmbr === '*ALL' && keyed) throw unsupported(`EXTMBR('*ALL') avec KEYED (fichier ${key}) : les accès par clé ne traversent pas les membres`, given.get('extmbr') ?? start);
  p.expect(TokenType.SEMICOLON);
  if (infds !== undefined) p.infdsNames.set(infds.toLowerCase(), key);
  if (infds !== undefined && local) p.localInfds.add(infds.toLowerCase());
  if (infds !== undefined && workstn) p.infdsWorkstn.add(infds.toLowerCase());
  p.fileNames.add(key);
  const finalUsage = usage ?? (workstn ? { input: true, output: true, update: false, delete: false }
    : { input: true, output: false, update: false, delete: false });
  p.fileUsage.set(key, finalUsage);
  if (commit) {
    if (template) throw unsupported('COMMIT sur un fichier TEMPLATE (non hérité par LIKEFILE)', given.get('commit')!);
    if (!finalUsage.output && !finalUsage.update && !finalUsage.delete) {
      throw unsupported('COMMIT sur un fichier sans USAGE modifiant (*OUTPUT, *UPDATE ou *DELETE)', given.get('commit')!);
    }
  }
  const node: FileDeclarationNode = { type: 'FileDeclaration', name: nameToken.value, keyed, usropn, usage: finalUsage, line: start.line };
  if (commit) node.commit = commit;
  if (workstn) node.device = 'workstn';
  if (indds !== undefined) node.indds = indds;
  if (infds !== undefined) node.infds = infds;
  if (sfile.length > 0) node.sfile = sfile;
  if (qualified) node.qualified = true;
  if (likefile) node.likefile = likefile.name.toUpperCase();
  if (template) { node.template = true; p.fileTemplates.set(key, node); }
  if (rename) node.rename = rename;
  if (prefix) node.prefix = prefix;
  if (extfile !== undefined) node.extfile = extfile;
  if (extdesc !== undefined) node.extdesc = extdesc;
  if (extmbr !== undefined) node.extmbr = extmbr;
  if (extmbrVariable !== undefined) node.extmbrVariable = extmbrVariable;
  if (recordLength !== undefined) { node.recordLength = recordLength; node.keyLength = keyLength; node.keyLoc = keyLoc; }
  return node;
}

// (modèle) de LIKEFILE : le fichier TEMPLATE doit être déclaré avant
export function parseLikefileModel(p: ParserState): FileDeclarationNode {
  p.expect(TokenType.LPAREN);
  const model = p.expectName();
  p.expect(TokenType.RPAREN);
  const name = model.value.toUpperCase();
  const template = p.fileTemplates.get(name);
  if (!template) {
    throw new Error(p.fileNames.has(name)
      ? `LIKEFILE(${name}) : ${name} n'est pas déclaré TEMPLATE (ligne ${model.line})`
      : `LIKEFILE(${name}) : modèle ${name} inconnu, il doit être déclaré TEMPLATE avant (ligne ${model.line})`);
  }
  return template;
}

// USAGE(*INPUT : *OUTPUT : *UPDATE : *DELETE) ; *UPDATE implique *INPUT, *DELETE implique *INPUT et *UPDATE
export function parseUsage(p: ParserState, word: Token): FileDeclarationNode['usage'] {
  const usage = { input: false, output: false, update: false, delete: false };
  if (!p.check(TokenType.LPAREN)) throw unsupported('USAGE de DCL-F sans valeur', word);
  p.advance();
  const given = new Set<string>();
  for (;;) {
    const value = p.advance();
    const name = value.value.toLowerCase();
    // Mot répété : refusé par le compilateur
    if (given.has(name)) throw new Error(`USAGE(${value.value.toUpperCase()}) répété (ligne ${value.line})`);
    given.add(name);
    if (name === '*input') usage.input = true;
    else if (name === '*output') usage.output = true;
    else if (name === '*update') { usage.update = true; usage.input = true; }
    else if (name === '*delete') { usage.delete = true; usage.update = true; usage.input = true; }
    else throw unsupported(`USAGE(${value.value.toUpperCase()}) de DCL-F`, value);
    if (p.check(TokenType.COLON)) { p.advance(); continue; }
    if (p.check(TokenType.RPAREN)) { p.advance(); break; }
    throw unsupported('USAGE de DCL-F mal formé', p.peek());
  }
  return usage;
}

// Entier littéral ou constante nommée numérique, borné ; texte = contenu des parenthèses
function integerArgument(p: ParserState, text: string, keyword: string, min: number, max: number, token: Token): number {
  let digits = text;
  if (!/^[0-9]+$/.test(text)) {
    const constant = p.constants.get(text.toLowerCase());
    if (!constant) throw unsupported(`${keyword.toUpperCase()}(${text.toUpperCase()}) (variable)`, token);
    if (constant.valueType !== 'number') throw unsupported(`${keyword.toUpperCase()}(${text.toUpperCase()}) avec une constante qui n'est pas un littéral numérique`, token);
    digits = String(constant.value);
  }
  const value = /^[0-9]+$/.test(digits) ? parseInt(digits) : NaN;
  if (!(value >= min && value <= max)) throw new Error(`${keyword.toUpperCase()}(${digits}) invalide à la ligne ${token.line} : un entier compris entre ${min} et ${max} est attendu`);
  return value;
}

// Fichier décrit par programme : DISK(n) avec KEYED(*CHAR:k) KEYLOC(p) ou sans clé ; incompatible avec les autres descriptions
function checkProgramDescribed(p: ParserState, key: string, extfile: string | undefined, d: { recordLength?: number; keyLength?: number; keyLoc?: number; keyed: boolean },
                               given: Map<string, Token>, workstn: boolean, line: number): void {
  const at = (word: string) => given.get(word)?.line ?? line;
  if (d.recordLength === undefined) {
    if (d.keyLoc !== undefined) throw unsupported('KEYLOC de DCL-F : il ne vaut que pour un fichier décrit par programme (DISK(longueur))', given.get('keyloc')!);
    if (d.keyLength !== undefined) throw unsupported(`KEYED(*CHAR:${d.keyLength}) de DCL-F : il ne vaut que pour un fichier décrit par programme (DISK(longueur))`, given.get('keyed')!);
    return;
  }
  if (extfile === '*EXTDESC') throw new Error(`EXTFILE(*EXTDESC) ne peut pas être combiné à DISK(n) : fichier décrit par programme ${key} (ligne ${at('extfile')})`);
  for (const word of ['extdesc', 'rename', 'prefix', 'extmbr', 'qualified', 'template', 'likefile', 'workstn']) {
    if (given.has(word)) throw new Error(`${word.toUpperCase()} ne peut pas être combiné à DISK(n) : fichier décrit par programme ${key} (ligne ${at(word)})`);
  }
  if (workstn) throw new Error(`DISK(n) sur un fichier écran ${key} (ligne ${line})`);
  if (d.keyed && d.keyLength === undefined) throw new Error(`Fichier ${key} : KEYED sans longueur de clé : KEYED(*CHAR:longueur) et KEYLOC(position) sont obligatoires avec DISK(n) (ligne ${at('keyed')})`);
  if (d.keyLength !== undefined && d.keyLoc === undefined) throw new Error(`Fichier ${key} : KEYED(*CHAR:${d.keyLength}) sans KEYLOC(position) (ligne ${at('keyed')})`);
  if (d.keyLength === undefined && d.keyLoc !== undefined) throw new Error(`Fichier ${key} : KEYLOC sans KEYED(*CHAR:longueur) (ligne ${at('keyloc')})`);
  if (d.keyLength !== undefined && d.keyLoc! + d.keyLength - 1 > d.recordLength) {
    throw new Error(`Fichier ${key} : la clé (KEYLOC ${d.keyLoc} + ${d.keyLength} octets) dépasse l'enregistrement de ${d.recordLength} octets (ligne ${at('keyloc')})`);
  }
}
