import { TokenType, ASTNode, ElementRef } from '../../types';
import { ParserState } from '../state';
import { isOpcode } from '../subroutines';
import { checkWritable } from './assignment';
import { parseElement } from '../expressions/element';

export const isEvalCorr = (p: ParserState): boolean => isOpcode(p, 'eval-corr');

// Opérande : nom de DS, ou élément ds(i) d'une DS tableau
function parseOperand(p: ParserState): { name: string; element?: ElementRef } {
  if (!p.isName()) throw new Error(`EVAL-CORR attend des noms de structures de données (ligne ${p.peek().line})`);
  const nameToken = p.advance();
  if (p.check(TokenType.LPAREN) && p.arrayNames.has(nameToken.value.toLowerCase())) {
    return { name: nameToken.value, element: parseElement(p, nameToken, false) };
  }
  return { name: nameToken.value };
}

// EVAL-CORR cible = source ; (DS ou élément de DS tableau des deux côtés, sans expression)
export function parseEvalCorr(p: ParserState): ASTNode {
  const line = p.advance().line;
  const target = parseOperand(p);
  p.expect(TokenType.EQUALS);
  const source = parseOperand(p);
  if (!p.check(TokenType.SEMICOLON)) throw new Error(`EVAL-CORR n'accepte pas d'expression : seulement ds1 = ds2 (ligne ${p.peek().line})`);
  p.advance();
  checkWritable(p, target.name, line);
  return { type: 'EvalCorr', target, source, line } as ASTNode;
}
