import { TokenType, ASTNode, ExpressionNode, DataTypeNode, DimNode, DataAreaInfo } from '../../types';
import { isDateTimeType } from '../../datetime';
import { ParserState } from '../state';
import { ctdataRecords } from './ctdata';
import { unsupported } from '../constants';
import { parseDeclarationKeywords, parseDataType } from './keywords';
import { parseExpression } from '../expressions/operators';

// Options sans effet ici, sauf DATFMT et TIMFMT : un autre format que *ISO changerait les dates
export function parseControlOptions(p: ParserState): ASTNode {
  p.expect(TokenType.CTL_OPT);
  let debug = false;
  while (!p.check(TokenType.SEMICOLON) && !p.isAtEnd()) {
    const keyword = p.advance().value.toLowerCase();
    if (keyword === 'debug') {
      debug = !(p.check(TokenType.LPAREN) && p.peekNext()?.value.toLowerCase() === '*no');
    }
    if ((keyword === 'datfmt' || keyword === 'timfmt') && p.check(TokenType.LPAREN)) {
      p.advance();
      const format = p.advance();
      if (format.value.toLowerCase() !== '*iso' || !p.check(TokenType.RPAREN)) {
        const text = `${format.value}${p.check(TokenType.RPAREN) ? '' : p.peek().value}`.toUpperCase();
        throw unsupported(`CTL-OPT ${keyword.toUpperCase()}(${text})`, format);
      }
    }
  }
  p.expect(TokenType.SEMICOLON);
  return { type: 'ControlOptions', ...(debug ? { debug } : {}) } as any;
}

export function parseVariableDeclaration(p: ParserState): ASTNode {
  p.expect(TokenType.DCL_S);
  const name = p.expectName().value;
  const dataType = parseDataType(p);
  rememberDateTime(p, name, dataType);
  const dimOut: { dim?: DimNode; ctdata?: boolean; perrcd?: number; dtaara?: DataAreaInfo; based?: string } = {};
  const initialValue = parseDeclarationKeywords(p, 'DCL-S', dataType, undefined, name, dimOut);
  p.expect(TokenType.SEMICOLON);
  if (dimOut.dim) p.arrayNames.set(name.toLowerCase(), { auto: dimOut.dim.auto });
  const ctdata = dimOut.ctdata ? ctdataRecords(p, name, dataType, dimOut.dim, dimOut.perrcd ?? 1) : undefined;
  if (dimOut.perrcd && !ctdata) throw new Error(`PERRCD exige CTDATA (tableau ${name.toUpperCase()})`);
  if (dimOut.based) {
    const numeric = ['packed', 'zoned', 'int', 'uns'].includes(dataType.typeName);
    if (dataType.typeName !== 'char' && !numeric) throw unsupported(`BASED sur le type ${dataType.typeName.toUpperCase()} de ${name.toUpperCase()} (seuls CHAR, PACKED, ZONED, INT et UNS sont supportés)`, p.tokens[p.pos - 1]);
    if (numeric && dimOut.dim) throw unsupported(`BASED avec DIM sur le type ${dataType.typeName.toUpperCase()} de ${name.toUpperCase()} (seuls les tableaux CHAR sont supportés)`, p.tokens[p.pos - 1]);
    if (dimOut.dim?.auto) throw unsupported(`BASED avec DIM(*AUTO) sur ${name.toUpperCase()} (les éléments d'un tableau dans le tas sont en nombre fixe)`, p.tokens[p.pos - 1]);
    if (dimOut.dtaara || dimOut.ctdata) throw unsupported(`BASED combiné à DTAARA ou CTDATA sur ${name.toUpperCase()}`, p.tokens[p.pos - 1]);
    if (initialValue) throw new Error(`INZ est impossible sur la variable basée ${name.toUpperCase()} (ligne ${p.tokens[p.pos - 1].line})`);
  }
  if (dimOut.dtaara) {
    if (dimOut.dim) throw unsupported(`DTAARA sur le tableau ${name.toUpperCase()}`, p.tokens[p.pos - 1]);
    if (p.inProcedure) throw new Error(`DTAARA de ${name.toUpperCase()} : mot-clé permis seulement dans la section principale du source, pas dans une procédure`);
    p.dataAreas.set(name.toLowerCase(), dimOut.dtaara);
  }
  return { type: 'VariableDeclaration', name, dataType, initialValue, dim: dimOut.dim, ...(ctdata ? { ctdata } : {}), ...(dimOut.dtaara ? { dtaara: dimOut.dtaara } : {}), ...(dimOut.based ? { based: dimOut.based } : {}) };
}

export function parseConstantDeclaration(p: ParserState): ASTNode {
  p.expect(TokenType.DCL_C);
  const name = p.expectName().value;
  const value = parseExpression(p);
  p.expect(TokenType.SEMICOLON);
  p.readOnlyNames.set(name.toLowerCase(), 'une constante');
  p.constants.set(name.toLowerCase(), value);
  return { type: 'ConstantDeclaration', name, value };
}

// Une déclaration d'un autre type masque un nom date homonyme (variable locale)
export function rememberDateTime(p: ParserState, name: string, dataType: DataTypeNode): void {
  p.readOnlyNames.delete(name.toLowerCase()); // Une déclaration locale masque la constante
  p.arrayNames.delete(name.toLowerCase()); // ... et le tableau global homonyme
  if (isDateTimeType(dataType.typeName)) {
    p.dateTimeNames.add(name.toLowerCase());
  } else {
    p.dateTimeNames.delete(name.toLowerCase());
  }
}

// Valeurs spéciales permises dans INZ selon le type déclaré
export function inzSpecials(p: ParserState, dataType: DataTypeNode): string[] {
  if (dataType.typeName === 'date') return ['*loval', '*hival', '*sys', '*job'];
  if (isDateTimeType(dataType.typeName)) return ['*loval', '*hival', '*sys'];
  return [];
}

// Valeur spéciale propre aux dates à la position courante, si elle est permise ici
// (et suivie du token de fin attendu, s'il est donné)
export function parseDateTimeSpecial(p: ParserState, allowed: string[], end?: TokenType): ExpressionNode | undefined {
  const token = p.peek();
  if (token.type !== TokenType.SPECIAL_VALUE || !allowed.includes(token.value)) return undefined;
  if (end !== undefined && p.peekNext()?.type !== end) return undefined;
  p.advance();
  return { type: 'Expression', value: token.value, valueType: 'special' };
}
