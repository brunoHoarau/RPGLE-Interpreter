// SND-MSG{(E)} {type} texte | %MSG(id : fichier {: remplacement}) {%TARGET(*SELF | *CALLER)} ;
import { ASTNode, ExpressionNode, SndMsgNode, Token, TokenType } from '../../types';
import { ParserState } from '../state';
import { unsupported } from '../constants';
import { parseExpression } from '../expressions/operators';

const TYPES = new Set(['info', 'comp', 'diag', 'escape', 'notify', 'status']);
const isBuiltin = (p: ParserState, name: string): boolean => p.check(TokenType.BUILTIN) && p.peek().value.toLowerCase() === name;

export function parseSndMsg(p: ParserState, nameToken: Token): ASTNode {
  let extender = false;
  if (p.check(TokenType.LPAREN)) {
    const { text, end } = p.parenText();
    if (text.toLowerCase() !== 'e') throw unsupported(`L'extenseur (${text.toUpperCase()}) de SND-MSG`, nameToken);
    extender = true;
    p.pos = end + 1;
  }
  let msgType: SndMsgNode['msgType'] = 'info';
  if (p.check(TokenType.SPECIAL_VALUE)) {
    const typeToken = p.advance();
    const word = typeToken.value.toLowerCase().slice(1);
    if (!TYPES.has(word)) throw unsupported(`Le type de message ${typeToken.value.toUpperCase()} de SND-MSG`, typeToken);
    msgType = word as SndMsgNode['msgType'];
  }
  const node: SndMsgNode = { type: 'SndMsg', msgType, target: msgType === 'info' ? 'self' : 'caller', extender, line: nameToken.line };
  if (p.check(TokenType.SEMICOLON)) throw new Error(`SND-MSG : le message (texte ou %MSG) est attendu (ligne ${nameToken.line})`);
  if (isBuiltin(p, '%msg')) node.msg = parseMsg(p);
  else node.text = parseExpression(p);
  if (isBuiltin(p, '%target')) node.target = parseTarget(p);
  p.expect(TokenType.SEMICOLON);
  return node;
}

function parseMsg(p: ParserState): NonNullable<SndMsgNode['msg']> {
  p.advance();
  p.expect(TokenType.LPAREN);
  const id = parseExpression(p);
  p.expect(TokenType.COLON);
  const file = parseExpression(p);
  let replacement: ExpressionNode | undefined;
  if (p.check(TokenType.COLON)) {
    const colon = p.advance();
    replacement = parseExpression(p);
    if (replacement.valueType === 'identifier' && p.dsInfo.has(String(replacement.value).toLowerCase())) {
      throw unsupported('%MSG avec une structure de données comme texte de remplacement', colon);
    }
  }
  p.expect(TokenType.RPAREN);
  return { id, file, ...(replacement ? { replacement } : {}) };
}

function parseTarget(p: ParserState): SndMsgNode['target'] {
  const keyword = p.advance();
  p.expect(TokenType.LPAREN);
  const arg = p.advance();
  const word = arg.value.toLowerCase();
  if (word !== '*self' && word !== '*caller') throw unsupported(`%TARGET(${arg.value.toUpperCase()}) (seuls *SELF et *CALLER)`, keyword);
  if (p.check(TokenType.COLON)) throw unsupported('%TARGET avec un décalage dans la pile d\'appels', keyword);
  p.expect(TokenType.RPAREN);
  return word === '*self' ? 'self' : 'caller';
}
