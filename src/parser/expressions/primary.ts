import { refuseGroup, refuseTemplate } from '../declarations/ds-nested';
import { TokenType, ExpressionNode, Token } from '../../types';
import { isSupportedBuiltin } from '../../builtins';
import { formatKinds } from '../../datefmt';
import { parseIso, unitFromName } from '../../datetime';
import { EDIT_CODE } from '../../editc';
import { ParserState } from '../state';
import { DATETIME_LITERALS, FILE_BUILTINS, INDICATOR, SUPPORTED_SPECIAL_VALUES, NO_ARGUMENT_BUILTINS, FORMAT_BUILTINS, UNIT_ARGUMENT, BUILTIN_ARITY, unsupported } from '../constants';
import { requireFile } from '../file-operations';
import { parseCallArguments } from '../statements/assignment';
import { parseExpression } from './operators';
import { parseLookup } from './array-operand';
import { parseElement, elementExpression, refuseUnindexed } from './element';

// Unité de %DIFF / %SUBDT : *YEARS, *Y, *MONTHS, *M... ; inconnue : erreur, comme à la compilation
export function isUnitToken(p: ParserState): boolean {
  const token = p.peek();
  return token.type === TokenType.SPECIAL_VALUE && !!unitFromName(token.value);
}

export function parseUnitArgument(p: ParserState, builtin: string): ExpressionNode {
  const token = p.peek();
  if (token.type !== TokenType.SPECIAL_VALUE || !unitFromName(token.value)) {
    throw new Error(`${builtin.toUpperCase()} : unité ${token.value.toUpperCase()} inconnue (ligne ${token.line})`);
  }
  p.advance();
  return { type: 'Expression', value: token.value.toLowerCase(), valueType: 'special' };
}

// 2e argument de %CHAR / %DATE / %TIME / %TIMESTAMP : un format de date ou d'heure (séparateur par défaut)
export function parseFormatArgument(p: ParserState, builtin: string): ExpressionNode {
  const token = p.peek();
  if (token.type === TokenType.SPECIAL_VALUE) {
    const name = token.value.toLowerCase();
    const isoTimestamp = name === '*iso' || name === '*iso0';
    const known = formatKinds(name).length > 0 || isoTimestamp;
    if (known && (builtin.toLowerCase() !== '%timestamp' || isoTimestamp)) {
      p.advance();
      return { type: 'Expression', value: name, valueType: 'special' };
    }
  }
  throw unsupported(`${builtin.toUpperCase()} avec le 2e argument ${token.value.toUpperCase()}`, token);
}

export function parsePrimary(p: ParserState): ExpressionNode {
  if (p.check(TokenType.NUMBER)) {
    const text = p.advance().value;
    const node: ExpressionNode = { type: 'Expression', value: parseFloat(text), valueType: 'number' };
    if (/e/i.test(text)) {
      node.isFloat = true;
      return node;
    }
    if (text.includes('.')) {
      node.hasDecimalPoint = true;
      node.decimals = text.length - text.indexOf('.') - 1;
    }
    return node;
  }

  if (p.check(TokenType.STRING)) {
    const token = p.advance();
    return token.hex ? { type: 'Expression', value: token.value, valueType: 'string', hex: true } : { type: 'Expression', value: token.value, valueType: 'string' };
  }

  const literalKind = DATETIME_LITERALS.get(p.peek().type);
  if (literalKind) {
    const token = p.advance();
    const value = parseIso(literalKind, token.value);
    if (!value) {
      const letter = { date: 'D', time: 'T', timestamp: 'Z' }[literalKind];
      throw new Error(`${letter}'${token.value}' : littéral ${literalKind.toUpperCase()} invalide (ligne ${token.line})`);
    }
    return { type: 'Expression', value, valueType: 'datetime' };
  }

  if (p.check(TokenType.SPECIAL_VALUE)) {
    const token = p.advance();
    const value = token.value.toLowerCase();
    if (!SUPPORTED_SPECIAL_VALUES.has(value) && !INDICATOR.test(value)) {
      throw unsupported(`La valeur spéciale ${value.toUpperCase()}`, token);
    }
    return { type: 'Expression', value, valueType: 'special' };
  }

  if (p.check(TokenType.BUILTIN)) {
    const token = p.advance();
    const name = token.value;
    if (!isSupportedBuiltin(name)) {
      throw unsupported(`La fonction ${name.toUpperCase()}`, token);
    }
    // %EOF, %FOUND, %EQUAL, %OPEN : l'argument est un nom de fichier, non évalué
    if (FILE_BUILTINS.has(name.toLowerCase())) {
      const args: ExpressionNode[] = [];
      if (p.check(TokenType.LPAREN) && p.peekNext()?.type === TokenType.RPAREN) {
        p.advance(); p.advance(); // %EOF() équivaut à %EOF
        if (name.toLowerCase() === '%open') throw new Error(`%OPEN attend un nom de fichier (ligne ${token.line})`);
      } else if (p.check(TokenType.LPAREN)) {
        p.advance();
        const fileToken = p.expectName();
        requireFile(p, fileToken.value, fileToken.line, true);
        args.push({ type: 'Expression', value: fileToken.value, valueType: 'file' });
        p.expect(TokenType.RPAREN);
      } else if (name.toLowerCase() === '%open') {
        throw new Error(`%OPEN attend un nom de fichier (ligne ${token.line})`);
      }
      return { type: 'Expression', value: { name, args }, valueType: 'builtin' };
    }
    if (name.toLowerCase() === '%lookup') return parseLookup(p, name, token.line);
    if (name.toLowerCase() === '%size') return parseSize(p, name, token.line);
    // %PADDR('NOM') ou %PADDR(prototype) : le nom n'est pas évalué comme une variable
    if (name.toLowerCase() === '%paddr') {
      p.expect(TokenType.LPAREN);
      const target = p.advance();
      if (target.type !== TokenType.STRING && target.type !== TokenType.IDENTIFIER) throw unsupported('%PADDR avec autre chose qu\'un littéral ou un nom de prototype', target);
      p.expect(TokenType.RPAREN);
      return { type: 'Expression', value: { name, args: [{ type: 'Expression', value: target.value, valueType: target.type === TokenType.STRING ? 'string' : 'identifier' }] }, valueType: 'builtin' };
    }
    // %ADDR(v : *DATA) : adresse des données d'un VARCHAR (après le préfixe de longueur)
    if (name.toLowerCase() === '%addr' && p.check(TokenType.LPAREN)) {
      const save = p.pos;
      p.advance();
      let first: ExpressionNode | undefined;
      try { first = parseExpression(p); } catch { /* nom de tableau seul, etc. : traité plus bas */ }
      const dataToken = p.peekNext();
      if (first && p.check(TokenType.COLON) && dataToken?.type === TokenType.SPECIAL_VALUE && dataToken.value.toLowerCase() === '*data') {
        p.advance();
        p.advance();
        p.expect(TokenType.RPAREN);
        return { type: 'Expression', value: { name, args: [first, { type: 'Expression', value: '*data', valueType: 'special' }] }, valueType: 'builtin' };
      }
      p.pos = save;
    }
    // %ADDR(tableau) : adresse du premier élément (le nom seul, sans index)
    if (name.toLowerCase() === '%addr' && p.check(TokenType.LPAREN) && p.peekNext() && p.arrayNames.has(String(p.peekNext()!.value).toLowerCase()) && p.tokens[p.pos + 2]?.type === TokenType.RPAREN) {
      p.advance();
      const arrayToken = p.advance();
      p.advance();
      return { type: 'Expression', value: { name, args: [{ type: 'Expression', value: arrayToken.value, valueType: 'array' }] }, valueType: 'builtin' };
    }
    // %ELEM(tableau) : l'argument est un nom de tableau, non évalué
    if (name.toLowerCase() === '%elem') {
      p.expect(TokenType.LPAREN);
      const arrayToken = p.expectName();
      if (!p.arrayNames.has(arrayToken.value.toLowerCase())) {
        throw new Error(`%ELEM attend le nom d'un tableau : ${arrayToken.value.toUpperCase()} n'en est pas un (ligne ${arrayToken.line})`);
      }
      p.expect(TokenType.RPAREN);
      return { type: 'Expression', value: { name, args: [{ type: 'Expression', value: arrayToken.value, valueType: 'array' }] }, valueType: 'builtin' };
    }
    // %DATE, %TIME et %TIMESTAMP sont valides sans parenthèses
    if (NO_ARGUMENT_BUILTINS.has(name.toLowerCase()) && !p.check(TokenType.LPAREN)) {
      return { type: 'Expression', value: { name, args: [] }, valueType: 'builtin' };
    }
    p.expect(TokenType.LPAREN);
    const args: ExpressionNode[] = [];

    const lower = name.toLowerCase();
    while (!p.check(TokenType.RPAREN)) {
      if (args.length === 2 && lower === '%char') {
        throw new Error(`%CHAR accepte au plus 2 arguments (ligne ${token.line})`);
      }
      if (args.length === 2 && lower === '%editc') {
        throw unsupported('%EDITC avec un 3e argument (*ASTFILL, *CURSYM ou monnaie)', p.peek());
      }
      if (args.length === 2 && lower === '%subdt') {
        throw unsupported('%SUBDT avec plus de 2 arguments', p.peek());
      }
      if (args.length === 1 && FORMAT_BUILTINS.has(lower)) {
        args.push(parseFormatArgument(p, name));
      } else if (UNIT_ARGUMENT.has(lower) && (UNIT_ARGUMENT.get(lower) === args.length || isUnitToken(p))) {
        args.push(parseUnitArgument(p, name));
      } else {
        args.push(parseExpression(p));
      }
      if (p.check(TokenType.COLON) || p.check(TokenType.COMMA)) {
        p.advance();
      }
    }

    p.expect(TokenType.RPAREN);
    if (lower === '%editc' && args.length === 2) checkEditCode(args[1], token);
    if ((lower === '%bitand' || lower === '%bitor') && args.length < 2) {
      throw new Error(`${name.toUpperCase()} attend au moins 2 arguments (ligne ${token.line})`);
    }
    const arity = BUILTIN_ARITY[lower];
    if (arity !== undefined && args.length !== arity) {
      throw new Error(`${name.toUpperCase()} attend ${arity} argument${arity > 1 ? 's' : ''} (ligne ${token.line})`);
    }
    return { type: 'Expression', value: { name, args }, valueType: 'builtin' };
  }

  if (p.isName()) {
      // 🔥 CORRECTION : Gérer la notation pointée dans les expressions
      const nameToken = p.advance();
      let name = nameToken.value;
      if (p.arrayNames.has(name.toLowerCase())) {
        if (!p.check(TokenType.LPAREN)) throw refuseUnindexed(p, name, nameToken);
        return elementExpression(parseElement(p, nameToken, false));
      }

      // Si on a un '.', on continue à lire les parties suivantes
      while (p.check(TokenType.DOT)) {
          p.advance(); // Consomme le '.'
          const nextPart = p.expectName().value;
          name += '.' + nextPart;
      }

      refuseGroup(p, name, nameToken);
      refuseTemplate(p, name, nameToken);
      if (p.check(TokenType.LPAREN)) {
          const args = parseCallArguments(p);
          return { type: 'Expression', value: { name, args }, valueType: 'call' };
      }

      return { type: 'Expression', value: name, valueType: 'identifier' };
  }

  if (p.check(TokenType.LPAREN)) {
    p.advance();
    const expr = parseExpression(p);
    p.expect(TokenType.RPAREN);
    return expr;
  }

  throw new Error(`Expression inattendue à la ligne ${p.peek().line}`);
}

// Le code d'édition de %EDITC est un littéral d'un caractère valide : le compilateur refuse le reste
function checkEditCode(arg: ExpressionNode, token: Token): void {
  if (arg.valueType !== 'string' || !EDIT_CODE.test(String(arg.value))) {
    throw new Error(`%EDITC : code d'édition invalide, un littéral parmi 1-4, A-D, J-Q, X, Y, Z est attendu (ligne ${token.line})`);
  }
}

// %SIZE(zone {: *ALL}) : un tableau entier est accepté (taille d'un élément, ou de tous avec *ALL)
function parseSize(p: ParserState, name: string, line: number): ExpressionNode {
  p.expect(TokenType.LPAREN);
  const next = p.peek();
  const after = p.peekNext();
  const wholeArray = p.arrayNames.has(String(next.value).toLowerCase())
    && after !== undefined && after.type !== TokenType.LPAREN;
  const args: ExpressionNode[] = [wholeArray
    ? { type: 'Expression', value: String(p.advance().value), valueType: 'array' }
    : (() => { p.templateOk++; try { return parseExpression(p); } finally { p.templateOk--; } })()];
  if (p.check(TokenType.COLON)) {
    p.advance();
    const all = p.advance();
    if (String(all.value).toLowerCase() !== '*all') {
      throw new Error(`%SIZE : le 2e argument ne peut être que *ALL (ligne ${line})`);
    }
    args.push({ type: 'Expression', value: '*all', valueType: 'special' });
  }
  p.expect(TokenType.RPAREN);
  return { type: 'Expression', value: { name, args }, valueType: 'builtin' };
}
