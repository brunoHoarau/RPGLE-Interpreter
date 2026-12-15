// IN / OUT / UNLOCK sur une data area : IN{(E)} {*LOCK} zone ; OUT{(E)} {*LOCK} zone ; UNLOCK{(E)} zone ; zone peut être *DTAARA
import { ASTNode, DataAreaOperationNode, Token, TokenType } from '../../types';
import { ParserState } from '../state';

type Operation = DataAreaOperationNode['operation'];

const isWord = (t: Token | undefined, word: string): boolean => t !== undefined && t.value.toLowerCase() === word;

// (E) juste après l'opcode : renvoie sa longueur en jetons (0 si absent)
function extenderLength(p: ParserState): number {
  return p.check(TokenType.LPAREN) && isWord(p.peekNext(), 'e') && p.tokens[p.pos + 2]?.type === TokenType.RPAREN ? 3 : 0;
}

// L'instruction IN / OUT / UNLOCK courante (opcode déjà consommé) vise-t-elle une data area ?
// IN et OUT : toujours (les fichiers n'ont pas ces opcodes) sauf nom de variable ; UNLOCK : seulement si l'opérande est une data area
export function isDataAreaStatement(p: ParserState, operation: Operation): boolean {
  const at = p.pos + extenderLength(p);
  const first = p.tokens[at];
  if (!first || first.type === TokenType.SEMICOLON) return false;
  if (first.type === TokenType.EQUALS || first.type === TokenType.DOT || first.type === TokenType.LPAREN) return false;
  if (isWord(first, '*dtaara')) return true;
  if (operation === 'unlock') return p.dataAreas.has(first.value.toLowerCase()) && p.tokens[at + 1]?.type === TokenType.SEMICOLON;
  return isWord(first, '*lock') || first.type === TokenType.IDENTIFIER;
}

export function parseDataAreaOperation(p: ParserState, opToken: Token, operation: Operation): ASTNode {
  const extender = extenderLength(p) > 0;
  if (extender) p.pos += 3;
  let lock = false;
  if (operation !== 'unlock' && isWord(p.peek(), '*lock')) {
    p.advance();
    lock = true;
  }
  const target = p.advance();
  const word = target.value.toLowerCase();
  const verb = operation.toUpperCase();
  let area = '*dtaara';
  if (word !== '*dtaara') {
    area = word;
    const info = p.dataAreas.get(word);
    if (!info) throw new Error(`${verb} ${target.value.toUpperCase()} : ${target.value.toUpperCase()} n'est pas une data area, déclarez-la avec le mot-clé DTAARA (ligne ${target.line})`);
    if (!info.usrctl) throw new Error(`${verb} ${target.value.toUpperCase()} : DS DTAARA(*AUTO) sans *USRCTL, IN, OUT et UNLOCK sont impossibles (ligne ${target.line})`);
    if (lock && (info.name === '*LDA' || info.name === '*PDA')) throw new Error(`${verb} *LOCK ${target.value.toUpperCase()} : *LOCK est impossible sur la data area *LDA ou *PDA (ligne ${target.line})`);
  }
  p.expect(TokenType.SEMICOLON);
  return { type: 'DataAreaOperation', operation, area, lock, extender, line: opToken.line };
}

// DEALLOC{(EN)} pointeur ; renvoie undefined si l'instruction n'est pas un DEALLOC de pointeur (nom de variable ou de procédure)
export function parseDealloc(p: ParserState, opToken: Token): ASTNode | undefined {
  let letters = '';
  let at = p.pos;
  if (p.check(TokenType.LPAREN)) {
    const { text, end } = p.parenText();
    if (p.tokens[end]?.type !== TokenType.RPAREN || !/^[ne]+$/i.test(text)) return undefined;
    letters = text.toLowerCase();
    at = end + 1;
  }
  const target = p.tokens[at];
  if (target?.type !== TokenType.IDENTIFIER || p.tokens[at + 1]?.type !== TokenType.SEMICOLON) return undefined;
  p.pos = at + 2;
  return { type: 'Dealloc', pointer: target.value.toLowerCase(), noPointer: letters.includes('n'), extender: letters.includes('e'), line: opToken.line };
}
