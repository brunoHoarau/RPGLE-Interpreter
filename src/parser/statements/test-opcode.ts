// TEST(E{D|T|Z}) {*ISO | *ISO0} zone : validité d'une date, d'une heure ou d'un timestamp
import { ASTNode, DumpNode, TestNode, Token, TokenType } from '../../types';
import { parseExpression } from '../expressions/operators';
import { ParserState } from '../state';
import { unsupported } from '../constants';

const KINDS: { [letter: string]: TestNode['kind'] } = { d: 'date', t: 'time', z: 'timestamp' };

// Le mot TEST (déjà consommé) est-il l'opcode ? Sinon : variable, tableau ou procédure nommés test
export function isTestOpcode(p: ParserState): boolean {
  const operand = (t: Token | undefined) => t?.type === TokenType.IDENTIFIER || t?.type === TokenType.SPECIAL_VALUE;
  if (!p.check(TokenType.LPAREN)) return p.check(TokenType.IDENTIFIER) || p.check(TokenType.SPECIAL_VALUE);
  const { text, end } = p.parenText();
  return /^[edtz]+$/i.test(text) && p.tokens[end]?.type === TokenType.RPAREN && operand(p.tokens[end + 1]);
}

export function parseTest(p: ParserState, nameToken: Token): ASTNode {
  let letters = '';
  if (p.check(TokenType.LPAREN)) {
    const { text, end } = p.parenText();
    letters = text.toLowerCase();
    p.pos = end + 1;
  }
  if (!letters.includes('e')) throw new Error(`TEST exige l'extenseur (E) : sans lui l'erreur 112 arrêterait le programme (ligne ${nameToken.line})`);
  const kindLetters = letters.replace('e', '');
  if (kindLetters.length > 1 || (kindLetters.length === 1 && !(kindLetters in KINDS))) {
    throw new Error(`TEST(${letters.toUpperCase()}) : un seul des extenseurs D, T ou Z est permis (ligne ${nameToken.line})`);
  }
  let format: TestNode['format'] = 'iso';
  const formatToken = p.check(TokenType.SPECIAL_VALUE) ? p.advance() : undefined;
  if (formatToken) {
    const word = formatToken.value.toLowerCase();
    if (word !== '*iso' && word !== '*iso0') throw unsupported(`TEST avec le format ${formatToken.value.toUpperCase()} (seuls *ISO et *ISO0)`, formatToken);
    format = word === '*iso0' ? 'iso0' : 'iso';
  }
  const target = p.expectName();
  if (p.check(TokenType.LPAREN)) throw unsupported(`TEST d'un élément de tableau (${target.value.toUpperCase()}(...))`, target);
  let field = target.value;
  while (p.check(TokenType.DOT)) {
    p.advance();
    field += '.' + p.expectName().value;
  }
  p.expect(TokenType.SEMICOLON);
  const node: TestNode = { type: 'Test', format, field, line: nameToken.line };
  if (p.mayBeDateTime(field)) {
    if (kindLetters || formatToken) throw new Error(`TEST de ${field.toUpperCase()}, champ date, heure ou timestamp : seul l'extenseur (E) est permis, sans format (ligne ${nameToken.line})`);
    return node;
  }
  if (!kindLetters) throw new Error(`TEST de ${field.toUpperCase()} : un des extenseurs D, T ou Z est exigé pour une zone caractère ou numérique (ligne ${nameToken.line})`);
  node.kind = KINDS[kindLetters];
  return node;
}

// DUMP{(A)} {identifiant} : le mot DUMP (déjà consommé) est-il l'opcode ? Sinon : variable ou procédure nommées dump
export function isDumpOpcode(p: ParserState): boolean {
  if (p.check(TokenType.SEMICOLON) || p.check(TokenType.STRING) || p.check(TokenType.IDENTIFIER)) return true;
  if (!p.check(TokenType.LPAREN)) return false;
  const { text, end } = p.parenText();
  return text.toLowerCase() === 'a' && p.tokens[end]?.type === TokenType.RPAREN;
}

export function parseDump(p: ParserState, nameToken: Token): ASTNode {
  let always = false;
  if (p.check(TokenType.LPAREN)) {
    const { end } = p.parenText();
    always = true;
    p.pos = end + 1;
  }
  const node: DumpNode = { type: 'Dump', always, line: nameToken.line };
  if (!p.check(TokenType.SEMICOLON)) node.title = parseExpression(p);
  p.expect(TokenType.SEMICOLON);
  return node;
}
