// DATA-INTO{(E)} cible %DATA(document {: options}) %PARSER(analyseur) ;
import { ASTNode, DataIntoNode, Token, TokenType } from '../../types';
import { ParserState } from '../state';
import { unsupported } from '../constants';
import { parseExpression } from '../expressions/operators';

const isBuiltin = (p: ParserState, name: string): boolean => p.check(TokenType.BUILTIN) && p.peek().value.toLowerCase() === name;

export function parseDataInto(p: ParserState, nameToken: Token): ASTNode {
  let extender = false;
  if (p.check(TokenType.LPAREN)) {
    const { text, end } = p.parenText();
    if (text.toLowerCase() !== 'e') throw unsupported(`L'extenseur (${text.toUpperCase()}) de DATA-INTO`, nameToken);
    extender = true;
    p.pos = end + 1;
  }
  if (isBuiltin(p, '%handler')) throw unsupported('DATA-INTO avec %HANDLER', p.peek());
  const target = p.expectName();
  let name = target.value;
  while (p.check(TokenType.DOT)) {
    p.advance();
    name += '.' + p.expectName().value;
  }
  if (p.check(TokenType.LPAREN)) throw unsupported(`DATA-INTO d'un élément de tableau (${target.value.toUpperCase()}(...))`, target);
  if (!isBuiltin(p, '%data')) throw new Error(`DATA-INTO : %DATA(document {: options}) est attendu après la cible (ligne ${nameToken.line})`);
  p.advance();
  p.expect(TokenType.LPAREN);
  const document = parseExpression(p);
  let options;
  if (p.check(TokenType.COLON)) {
    p.advance();
    options = parseExpression(p);
  }
  p.expect(TokenType.RPAREN);
  if (!isBuiltin(p, '%parser')) throw new Error(`DATA-INTO : %PARSER(analyseur) est attendu après %DATA (ligne ${nameToken.line})`);
  p.advance();
  p.expect(TokenType.LPAREN);
  const parser = parseExpression(p);
  if (p.check(TokenType.COLON)) throw unsupported('Les options de l\'analyseur (2e opérande de %PARSER)', p.peek());
  p.expect(TokenType.RPAREN);
  p.expect(TokenType.SEMICOLON);
  const node: DataIntoNode = { type: 'DataInto', target: name, document, parser, extender, line: nameToken.line };
  if (options) node.options = options;
  return node;
}
