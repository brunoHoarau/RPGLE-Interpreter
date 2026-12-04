// COMMIT [identifiant] / ROLBK, avec extenseur (E) ; mots-clés COMMIT de DCL-F ; instructions SQL de transaction
import { TokenType, Token, CommitNode } from '../../types';
import { ParserState } from '../state';
import { INDICATOR, unsupported } from '../constants';
import { parseExpression } from '../expressions/operators';

// Le mot (déjà consommé) est le code opération COMMIT/ROLBK, et non un nom de variable ou de procédure
export function isCommitOpcode(p: ParserState): boolean {
  if (p.check(TokenType.SEMICOLON) || p.check(TokenType.STRING) || p.check(TokenType.IDENTIFIER)) return true;
  if (!p.check(TokenType.LPAREN)) return false;
  const { text, end } = p.parenText();
  return /^[emr]+$/i.test(text) && p.tokens[end]?.type === TokenType.RPAREN;
}

export function parseCommit(p: ParserState, nameToken: Token, name: 'commit' | 'rolbk'): CommitNode {
  const node: CommitNode = { type: 'Commit', rollback: name === 'rolbk', line: nameToken.line };
  const label = name.toUpperCase();
  if (p.check(TokenType.LPAREN)) {
    const { text, end } = p.parenText();
    // Seul (E) existe : M et R ne portent que sur la précision numérique
    if (text.toLowerCase() !== 'e') throw unsupported(`L'extenseur (${text.toUpperCase()}) de ${label}`, nameToken);
    node.extender = true;
    p.pos = end + 1;
  }
  if (!p.check(TokenType.SEMICOLON)) {
    if (node.rollback) throw unsupported('Un opérande de ROLBK (ROLBK n\'en a pas)', nameToken);
    node.boundary = parseExpression(p);
  }
  p.expect(TokenType.SEMICOLON);
  return node;
}

// DCL-F ... COMMIT[(indicateur)] : le mot-clé est consommé ; renvoie l'indicateur (minuscules) s'il y en a un
export function parseCommitKeyword(p: ParserState, word: Token): { indicator?: string } {
  if (!p.check(TokenType.LPAREN)) return {};
  p.advance();
  const token = p.advance();
  const valid = (token.type === TokenType.SPECIAL_VALUE && INDICATOR.test(token.value.toLowerCase())) || token.type === TokenType.IDENTIFIER;
  if (!valid || !p.check(TokenType.RPAREN)) throw unsupported('COMMIT de DCL-F : un indicateur (*INxx ou variable indicateur) est attendu', word);
  p.advance();
  return { indicator: token.value.toLowerCase() };
}

// Instructions SQL de transaction non simulées ; isolation WITH refusée sur les instructions modifiantes (sur SELECT, déjà acceptée sans effet)
export function refuseSqlTransactionControl(sql: string, at: Token): void {
  if (/^\s*(savepoint|release\s+savepoint)\b/i.test(sql)) throw unsupported('SAVEPOINT SQL', at);
  if (/^\s*rollback\s+to\b/i.test(sql)) throw unsupported('ROLLBACK TO SAVEPOINT SQL', at);
  if (/^\s*(commit|rollback)\s+hold\b/i.test(sql)) throw unsupported('COMMIT / ROLLBACK HOLD SQL', at);
  if (/^\s*set\s+transaction\b/i.test(sql)) throw unsupported('SET TRANSACTION SQL', at);
  if (/^\s*(insert|update|delete)\b/i.test(sql) && /\bwith\s+(nc|ur|cs|rs|rr)(\s+keep\s+locks)?\s*$/i.test(sql)) throw unsupported("Le niveau d'isolation WITH NC/UR/CS/RS/RR d'une instruction SQL", at);
}
