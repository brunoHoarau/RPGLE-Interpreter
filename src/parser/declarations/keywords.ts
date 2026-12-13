import { Token, TokenType, ExpressionNode, DataTypeNode, DimNode, DataAreaInfo } from '../../types';
import { parseDtaara } from './dtaara';
import { formatKinds, normalizeFormat } from '../../datefmt';
import { DateTimeKind, isDateTimeType } from '../../datetime';
import { ParserState } from '../state';
import { TYPE_TOKENS, UNSUPPORTED_TYPE_TOKENS, unsupported } from '../constants';
import { inzSpecials, parseDateTimeSpecial } from './variables';
import { parseExpression } from '../expressions/operators';
import { parseDim } from './dim';

const defaultFormat = (p: ParserState, kind: string) => (kind === 'date' ? p.datfmt : kind === 'time' ? p.timfmt : '*iso');

// DATFMT(fmt) d'une date, TIMFMT(fmt) d'une heure
function isFormatKeyword(token: Token, dataType: DataTypeNode): boolean {
  const word = token.value.toLowerCase();
  return token.type === TokenType.IDENTIFIER && ((word === 'datfmt' && dataType.typeName === 'date') || (word === 'timfmt' && dataType.typeName === 'time'));
}

// Mots-clés d'une déclaration jusqu'au ';' : INZ, et POS pour un champ de DS (rangé dans fieldPos).
// DIM(...) n'est reçu que si dimOut est fourni (DCL-S) ; ailleurs, DIM est refusé.
// Renvoie la valeur de INZ(...), undefined pour INZ seul (valeur par défaut du type).
export function parseDeclarationKeywords(p: ParserState, context: string, dataType: DataTypeNode, fieldPos?: { pos?: number; overlay?: { target: string; pos?: number | '*next' } }, fieldName = '', dimOut?: { dim?: DimNode; ctdata?: boolean; perrcd?: number; dtaara?: DataAreaInfo; based?: string }): ExpressionNode | undefined {
  let initialValue: ExpressionNode | undefined;
  while (!p.check(TokenType.SEMICOLON) && !p.isAtEnd()) {
    const token = p.peek();
    if (token.type === TokenType.IDENTIFIER && token.value.toLowerCase() === 'inz') {
      p.advance();
      if (p.check(TokenType.LPAREN)) {
        p.advance();
        initialValue = parseDateTimeSpecial(p, inzSpecials(p, dataType), TokenType.RPAREN) ?? parseExpression(p);
        p.expect(TokenType.RPAREN);
        if (initialValue?.hex && ['packed', 'zoned', 'int', 'uns', 'float'].includes(dataType.typeName)) {
          throw unsupported(`INZ(X'..') sur une zone ${dataType.typeName.toUpperCase()} (littéral hexadécimal traité comme un nombre non signé)`, token);
        }
      }
    } else if (dimOut && token.type === TokenType.IDENTIFIER && token.value.toLowerCase() === 'dim' && p.peekNext()?.type === TokenType.LPAREN) {
      p.advance();
      if (dimOut.dim) throw new Error(`DIM indiqué deux fois à la ligne ${token.line}`);
      dimOut.dim = parseDim(p);
    } else if (dimOut && token.type === TokenType.IDENTIFIER && token.value.toLowerCase() === 'ctdata') {
      p.advance();
      dimOut.ctdata = true;
    } else if (dimOut && token.type === TokenType.IDENTIFIER && token.value.toLowerCase() === 'based' && p.peekNext()?.type === TokenType.LPAREN) {
      p.advance();
      p.advance();
      if (dimOut.based) throw new Error(`BASED indiqué deux fois pour ${fieldName.toUpperCase()} à la ligne ${token.line}`);
      dimOut.based = p.expectName().value.toLowerCase();
      p.expect(TokenType.RPAREN);
    } else if (dimOut && token.type === TokenType.IDENTIFIER && token.value.toLowerCase() === 'dtaara') {
      p.advance();
      if (dimOut.dtaara) throw new Error(`DTAARA indiqué deux fois pour ${fieldName.toUpperCase()} à la ligne ${token.line}`);
      dimOut.dtaara = parseDtaara(p, fieldName, dataType, token);
    } else if (dimOut && token.type === TokenType.IDENTIFIER && token.value.toLowerCase() === 'perrcd' && p.peekNext()?.type === TokenType.LPAREN) {
      p.advance();
      p.advance();
      const arg = p.advance();
      if (arg.type !== TokenType.NUMBER || !/^[0-9]+$/.test(arg.value) || parseInt(arg.value) < 1 || !p.check(TokenType.RPAREN)) {
        throw new Error(`PERRCD(${arg.value}) invalide à la ligne ${arg.line} : un entier supérieur ou égal à 1 est attendu`);
      }
      p.advance();
      dimOut.perrcd = parseInt(arg.value);
    } else if (fieldPos && token.type === TokenType.IDENTIFIER && token.value.toLowerCase() === 'overlay' && p.peekNext()?.type === TokenType.LPAREN) {
      p.advance();
      if (fieldPos.overlay) throw new Error(`OVERLAY indiqué deux fois pour le champ ${fieldName.toUpperCase()} à la ligne ${token.line}`);
      fieldPos.overlay = parseOverlay(p, fieldName, token.line);
    } else if (fieldPos && token.type === TokenType.IDENTIFIER && token.value.toLowerCase() === 'pos') {
      p.advance();
      if (fieldPos.pos !== undefined) throw new Error(`POS indiqué deux fois pour le champ ${fieldName.toUpperCase()} à la ligne ${token.line}`);
      p.expect(TokenType.LPAREN);
      const arg = p.advance();
      if (arg.type !== TokenType.NUMBER || !/^[0-9]+$/.test(arg.value) || parseInt(arg.value) < 1 || arg.value.length > 8 || parseInt(arg.value) > 16773104 || !p.check(TokenType.RPAREN)) {
        throw new Error(`POS(${arg.type === TokenType.RPAREN ? '' : arg.value}) invalide à la ligne ${arg.line} : un entier compris entre 1 et 16773104 est attendu`);
      }
      p.advance();
      fieldPos.pos = parseInt(arg.value);
    } else if (isFormatKeyword(token, dataType) && p.peekNext()?.type === TokenType.LPAREN) {
      p.advance();
      p.advance();
      const format = checkDateTimeFormat(p, dataType.typeName as 'date' | 'time', p.advance());
      p.expect(TokenType.RPAREN);
      if (format === '*iso' && defaultFormat(p, dataType.typeName) === '*iso') delete dataType.format;
      else dataType.format = format;
    } else {
      throw unsupported(`Le mot-clé ${token.value.toUpperCase()} de ${context}`, token);
    }
  }
  return initialValue;
}

// OVERLAY(cible) | OVERLAY(cible : pos) | OVERLAY(cible : *NEXT) ; la cible est un identifiant simple (sous-zone ou DS)
function parseOverlay(p: ParserState, fieldName: string, line: number): { target: string; pos?: number | '*next' } {
  p.expect(TokenType.LPAREN);
  const target = p.advance();
  if (target.type !== TokenType.IDENTIFIER) throw new Error(`OVERLAY de ${fieldName.toUpperCase()} à la ligne ${line} : un nom de sous-zone ou de DS est attendu`);
  let pos: number | '*next' | undefined;
  if (p.check(TokenType.COLON)) {
    p.advance();
    const arg = p.advance();
    if (arg.type === TokenType.SPECIAL_VALUE && arg.value.toLowerCase() === '*next') pos = '*next';
    else if (arg.type === TokenType.NUMBER && /^[0-9]+$/.test(arg.value) && parseInt(arg.value) >= 1 && arg.value.length <= 8) pos = parseInt(arg.value);
    else throw new Error(`OVERLAY(${target.value.toUpperCase()} : ${arg.value}) invalide à la ligne ${arg.line} : un entier supérieur ou égal à 1 ou *NEXT est attendu`);
  }
  p.expect(TokenType.RPAREN);
  return { target: target.value.toLowerCase(), ...(pos !== undefined ? { pos } : {}) };
}

export function parseDataType(p: ParserState): any {
  const typeToken = p.peek();
  if (UNSUPPORTED_TYPE_TOKENS.includes(typeToken.type)) {
    throw unsupported(`Le type ${typeToken.value.toUpperCase()}`, typeToken);
  }
  if (!TYPE_TOKENS.includes(typeToken.type)) {
    if (typeToken.type === TokenType.IDENTIFIER) {
      const word = typeToken.value.toLowerCase();
      const what = word === 'like' || word === 'likeds' || word === 'likerec' ? 'Le mot-clé' : 'Le type';
      throw unsupported(`${what} ${typeToken.value.toUpperCase()}`, typeToken);
    }
    throw new Error(`Type attendu à la ligne ${typeToken.line}, reçu '${typeToken.value}'`);
  }
  p.advance();
  const typeName = typeToken.value;
  if (typeToken.type === TokenType.POINTER && p.check(TokenType.LPAREN)) {
    const argument = p.peekNext();
    if (argument?.type !== TokenType.SPECIAL_VALUE || argument.value.toLowerCase() !== '*proc') throw unsupported(`POINTER(${argument?.value.toUpperCase()}) : seuls POINTER et POINTER(*PROC) sont supportés, le type`, typeToken);
    p.advance();
    p.advance();
    p.expect(TokenType.RPAREN);
    return { type: 'DataType', typeName, format: '*proc' };
  }
  if (isDateTimeType(typeName)) return parseDateTimeType(p, typeName);
  let length: number | undefined;
  let decimals: number | undefined;
  let format: string | undefined;

  if (p.check(TokenType.LPAREN)) {
    p.advance();
    length = parseInt(p.expect(TokenType.NUMBER).value);

    if (p.check(TokenType.COLON)) {
      p.advance();
      decimals = parseInt(p.expect(TokenType.NUMBER).value);
    }

    if (p.check(TokenType.IDENTIFIER) || p.check(TokenType.SPECIAL_VALUE)) {
      format = p.advance().value;
    }

    p.expect(TokenType.RPAREN);
  }

  if (typeToken.type === TokenType.FLOAT && ((length !== 4 && length !== 8) || decimals !== undefined)) {
    throw new Error(`FLOAT exige une longueur de 4 ou 8 octets (ligne ${typeToken.line})`);
  }
  return { type: 'DataType', typeName, length, decimals, format };
}

// date | date(fmt) | time | time(fmt) | timestamp | timestamp(6) ; sans format : celui de CTL-OPT DATFMT / TIMFMT
export function parseDateTimeType(p: ParserState, typeName: DateTimeKind): DataTypeNode {
  let format = typeName === 'date' ? p.datfmt : typeName === 'time' ? p.timfmt : '*iso';
  if (p.check(TokenType.LPAREN)) {
    p.advance();
    const arg = p.advance();
    if (typeName === 'timestamp') {
      if (arg.type !== TokenType.NUMBER || parseInt(arg.value) !== 6 || !p.check(TokenType.RPAREN)) {
        throw unsupported(`TIMESTAMP(${arg.value})`, arg);
      }
    } else {
      format = checkDateTimeFormat(p, typeName, arg);
    }
    p.expect(TokenType.RPAREN);
  }
  return { type: 'DataType', typeName, ...(format !== defaultFormat(p, typeName) || format !== '*iso' ? { format } : {}) };
}

// Format de date ou d'heure à la position courante (déjà lu : arg) ; le séparateur par défaut seul est supporté
export function checkDateTimeFormat(p: ParserState, kind: 'date' | 'time', arg: Token): string {
  const name = arg.value.toLowerCase();
  if (!formatKinds(name, false).includes(kind) || !p.check(TokenType.RPAREN)) {
    const text = `${arg.value}${p.check(TokenType.RPAREN) ? '' : p.peek().value}`.toUpperCase();
    throw unsupported(`Le format ${text} de ${kind.toUpperCase()}`, arg);
  }
  return normalizeFormat(kind, name);
}
