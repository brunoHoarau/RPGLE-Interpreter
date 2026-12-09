// ON-EXIT {indicateur} : section de nettoyage en fin de procédure, après le corps et ses sous-routines
import { ASTNode, TokenType } from '../types';
import { ParserState } from './state';
import { parseStatement } from './statements/statement';

const FORBIDDEN = new Set(['begsr', 'dump', 'exsr', 'goto', 'reset', 'tag']);

// ON-EXIT déjà reconnu (isOpcode) : renvoie l'indicateur de fin anormale et les instructions jusqu'à END-PROC
export function parseOnExit(p: ParserState): { indicator?: string; body: ASTNode[] } {
  const keyword = p.advance();
  let indicator: string | undefined;
  if (!p.check(TokenType.SEMICOLON)) indicator = p.expectName().value;
  p.expect(TokenType.SEMICOLON);
  const body: ASTNode[] = [];
  while (!p.check(TokenType.END_PROC) && !p.isAtEnd()) {
    const token = p.peek();
    const word = token.value.toLowerCase();
    if (/^dcl-|^end-ds$/.test(word)) throw new Error(`ON-EXIT (ligne ${keyword.line}) : déclaration ${token.value.toUpperCase()} impossible après ON-EXIT, déclarez-la avant (ligne ${token.line})`);
    if (FORBIDDEN.has(word) && p.peekNext()?.type !== TokenType.EQUALS) {
      throw new Error(`${token.value.toUpperCase()} est interdit dans la section ON-EXIT (ligne ${token.line})`);
    }
    body.push(parseStatement(p));
  }
  return { ...(indicator ? { indicator } : {}), body };
}
