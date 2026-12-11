import { TokenType, Token, ASTNode, FileOperationNode, ExpressionNode } from '../../types';
import { ParserState } from '../state';
import { isCommitOpcode, parseCommit } from './commitment';
import { UNSUPPORTED_OPCODES, unsupported, COMPOUND_OPERATORS } from '../constants';
import { parseDateTimeSpecial } from '../declarations/variables';
import { requireFile } from '../file-operations';
import { parseExpression } from '../expressions/operators';
import { parseElement, elementExpression, refuseUnindexed } from '../expressions/element';
import { isSubstringTarget, parseSubstringAssignment } from './substring';
import { parseSndMsg } from './snd-msg';
import { parseDataInto } from './data-into';
import { isDumpOpcode, isTestOpcode, parseDump, parseTest } from './test-opcode';
import { isDataAreaStatement, parseDataAreaOperation, parseDealloc } from './data-area';

// IBM i refuse à la compilation d'affecter une constante ou un paramètre CONST
export function checkWritable(p: ParserState, name: string, line: number): void {
  if (p.templateDs.has(name.split('.')[0].toLowerCase())) throw new Error(`${name.toUpperCase()} est une structure de données TEMPLATE : affectation refusée (ligne ${line})`);
  // d.x : la sous-zone d'un paramètre DS CONST est en lecture seule comme le paramètre
  const kind = p.readOnlyNames.get(name.toLowerCase()) ?? p.readOnlyNames.get(name.split('.')[0].toLowerCase());
  if (kind) {
    throw new Error(`${name} est ${kind} : affectation refusée par le compilateur IBM i (ligne ${line})`);
  }
}

export function checkCompound(p: ParserState): boolean {
  return COMPOUND_OPERATORS.has(p.peek().type);
}

export function advanceCompound(p: ParserState): string {
  return COMPOUND_OPERATORS.get(p.advance().type)!;
}

// x op= e  équivaut à  x = x op (e)
export function compoundValue(p: ParserState, target: string | ExpressionNode, operator: string): ExpressionNode {
  const right = parseExpression(p);
  const left: ExpressionNode = typeof target === 'string' ? { type: 'Expression', value: target, valueType: 'identifier' } : target;
  return { type: 'Expression', operator, left, right };
}

export function parseAssignmentOrCall(p: ParserState): ASTNode {
  const nameToken = p.expectName();
  let name = nameToken.value;
  const lower = name.toLowerCase();

  // CALLP [(E)] proc(...) : CALLP est facultatif en free form
  if (lower === 'callp' && (p.isName() || p.check(TokenType.LPAREN))) {
    if (p.check(TokenType.LPAREN)) {
      throw unsupported(`L'extenseur (${p.parenText().text.toUpperCase()}) de CALLP`, nameToken);
    }
    return parseAssignmentOrCall(p);
  }

  // EVAL var = expr ; les extenseurs (H, M, R) ne sont pas supportés
  if (lower === 'eval' && isSubstringTarget(p)) return parseSubstringAssignment(p, false);
  if (lower === 'eval' && (p.isName() || p.check(TokenType.LPAREN))) {
    if (p.check(TokenType.LPAREN)) {
      const extender = p.peekNext();
      throw unsupported(`EVAL(${(extender?.value ?? '').toUpperCase()})`, nameToken);
    }
    return parseAssignmentOrCall(p);
  }

  // EVALR{(MR)} var = expr : affectation cadrée à droite (cible char fixe, contrôlée à l'exécution).
  // M et R ne portent que sur la précision numérique : sans effet sur un résultat caractère.
  if (lower === 'evalr' && (p.isName() || p.check(TokenType.LPAREN) || isSubstringTarget(p))) {
    if (p.check(TokenType.LPAREN)) {
      const { text, end } = p.parenText();
      if (!/^[mr]$/i.test(text) || p.tokens[end]?.type !== TokenType.RPAREN) {
        throw new Error(`EVALR(${text.toUpperCase()}) : EVALR n'admet que les extenseurs M et R (ligne ${nameToken.line})`);
      }
      p.pos = end + 1;
    }
    if (isSubstringTarget(p)) return parseSubstringAssignment(p, true);
    if (compoundBeforeEquals(p)) {
      throw new Error(`EVALR n'admet que l'affectation simple (=), pas +=, -=, *=, /= ni **= (ligne ${nameToken.line})`);
    }
    const node = parseAssignmentOrCall(p);
    if (node.type !== 'Assignment') throw new Error(`EVALR attend une affectation à la ligne ${nameToken.line}`);
    return { ...node, rightAdjust: true } as ASTNode;
  }

  // IN / OUT / UNLOCK d'une data area
  if ((lower === 'in' || lower === 'out' || lower === 'unlock') && isDataAreaStatement(p, lower)) return parseDataAreaOperation(p, nameToken, lower);

  if (lower === 'test' && isTestOpcode(p)) return parseTest(p, nameToken);
  if (lower === 'snd-msg') return parseSndMsg(p, nameToken);
  if (lower === 'data-into') return parseDataInto(p, nameToken);
  if (lower === 'dump' && isDumpOpcode(p)) return parseDump(p, nameToken);
  if (lower === 'dealloc') {
    const dealloc = parseDealloc(p, nameToken);
    if (dealloc) return dealloc;
  }

  // UNLOCK(E) fichier : seul l'extenseur E est accepté (N ne vaut que pour les lectures)
  let unlockExtender: FileOperationNode['extender'];
  if (lower === 'unlock' && p.check(TokenType.LPAREN)) {
    const { text, end } = p.parenText();
    if (p.tokens[end]?.type === TokenType.RPAREN && p.tokens[end + 1]?.type === TokenType.IDENTIFIER) {
      if (text.toLowerCase() !== 'e') throw unsupported(`L'extenseur (${text.toUpperCase()}) de UNLOCK`, nameToken);
      unlockExtender = { error: true, noLock: false };
      p.pos = end + 1;
    }
  }
  if ((lower === 'commit' || lower === 'rolbk') && isCommitOpcode(p)) return parseCommit(p, nameToken, lower);
  const isNameUse = p.check(TokenType.EQUALS) || checkCompound(p) || p.check(TokenType.DOT) || p.check(TokenType.LPAREN);
  // UNLOCK fichier : le fichier doit être déclaré
  if (lower === 'unlock' && !isNameUse && !p.check(TokenType.SEMICOLON)) {
    const fileToken = p.expectName();
    p.expect(TokenType.SEMICOLON);
    requireFile(p, fileToken.value, fileToken.line, true);
    const node: FileOperationNode = { type: 'FileOperation', operation: 'unlock', file: fileToken.value, line: nameToken.line };
    if (unlockExtender) node.extender = unlockExtender;
    return node;
  }
  if (UNSUPPORTED_OPCODES.has(lower) && !isNameUse) {
    throw unsupported(`L'opération ${name.toUpperCase()}`, nameToken);
  }

  // Tableau : arr(i) = ... ; le tableau entier (arr = ..., arr += ...) est refusé
  if (p.arrayNames.has(lower)) {
    // tableau = %SPLIT(...) / %LIST(...) : seule affectation de tableau entier permise
    const next = p.peekNext();
    if (p.check(TokenType.EQUALS) && next?.type === TokenType.BUILTIN && ['%split', '%list'].includes(next.value.toLowerCase())
      && !p.arrayNames.get(lower)?.ds) {
      checkWritable(p, name, nameToken.line);
      p.advance();
      const value = parseExpression(p);
      if (value.operator) throw unsupported(`${name.toUpperCase()} = expression contenant ${next.value.toUpperCase()}`, next);
      p.expect(TokenType.SEMICOLON);
      return { type: 'Assignment', variable: name, value };
    }
    if (!p.check(TokenType.LPAREN)) throw refuseUnindexed(p, name, nameToken);
    return parseElementAssignment(p, nameToken);
  }

  // Notation pointée : client.id
  while (p.check(TokenType.DOT)) {
    p.advance();
    name += '.' + p.expectName().value;
  }

  if (p.check(TokenType.EQUALS)) {
    checkWritable(p, name, nameToken.line);
    p.advance();
    const allowed = p.mayBeDateTime(name) ? ['*loval', '*hival'] : [];
    const value = parseDateTimeSpecial(p, allowed, TokenType.SEMICOLON) ?? parseExpression(p);
    p.expect(TokenType.SEMICOLON);
    return { type: 'Assignment', variable: name, value };
  }

  if (checkCompound(p)) {
    checkWritable(p, name, nameToken.line);
    const operator = advanceCompound(p);
    const value = compoundValue(p, name, operator);
    p.expect(TokenType.SEMICOLON);
    return { type: 'Assignment', variable: name, value };
  }

  if (p.check(TokenType.LPAREN)) {
    const args = parseCallArguments(p);
    if (p.check(TokenType.EQUALS) || checkCompound(p)) {
      throw unsupported(`L'affectation indicée de ${name.toUpperCase()}, qui n'est pas un tableau DIM déclaré (tableau)`, nameToken);
    }
    p.expect(TokenType.SEMICOLON);
    return { type: 'ProcedureCall', name, args };
  }

  if (p.check(TokenType.SEMICOLON)) {
    // Appel sans paramètre ni parenthèses : proc;
    p.advance();
    return { type: 'ProcedureCall', name, args: [] };
  }

  throw new Error(`Instruction non reconnue '${name}' à la ligne ${nameToken.line}`);
}

// Le premier opérateur d'affectation de l'instruction (hors parenthèses) est-il composé ?
function compoundBeforeEquals(p: ParserState): boolean {
  let depth = 0;
  for (let i = p.pos; i < p.tokens.length; i++) {
    const type = p.tokens[i].type;
    if (type === TokenType.SEMICOLON) return false;
    if (type === TokenType.LPAREN) depth++;
    else if (type === TokenType.RPAREN) depth--;
    else if (depth === 0 && type === TokenType.EQUALS) return false;
    else if (depth === 0 && COMPOUND_OPERATORS.has(type)) return true;
  }
  return false;
}

// Un appel de procédure se trouve-t-il dans l'expression ?
function containsCall(node: unknown): boolean {
  if (Array.isArray(node)) return node.some(containsCall);
  if (typeof node !== 'object' || node === null) return false;
  const record = node as Record<string, unknown>;
  return record.valueType === 'call' || Object.values(record).some(containsCall);
}

// arr(i) = expr ; arr(i) op= expr ; arr(*next) = expr
function parseElementAssignment(p: ParserState, nameToken: Token): ASTNode {
  const target = parseElement(p, nameToken, true);
  let value: ExpressionNode;
  if (p.check(TokenType.EQUALS)) {
    p.advance();
    const allowed = p.mayBeDateTime(target.field ? `${nameToken.value}.${target.field}` : nameToken.value) ? ['*loval', '*hival'] : [];
    value = parseDateTimeSpecial(p, allowed, TokenType.SEMICOLON) ?? parseExpression(p);
  } else if (checkCompound(p)) {
    if (target.index === '*next') throw new Error(`${nameToken.value.toUpperCase()}(*NEXT) ne peut pas être lu : affectation composée refusée (ligne ${nameToken.line})`);
    if (containsCall(target.index)) {
      throw unsupported(`L'affectation composée de ${nameToken.value.toUpperCase()}(…) dont l'index contient un appel de procédure (l'index serait évalué deux fois)`, nameToken);
    }
    value = compoundValue(p, elementExpression(target), advanceCompound(p));
  } else {
    throw new Error(`Instruction non reconnue '${nameToken.value}(...)' à la ligne ${nameToken.line} : un élément de tableau n'est pas un appel`);
  }
  p.expect(TokenType.SEMICOLON);
  return { type: 'Assignment', variable: nameToken.value, target, value };
}

// Arguments d'appel : (a: b: c), la virgule est tolérée
export function parseCallArguments(p: ParserState): ExpressionNode[] {
  p.expect(TokenType.LPAREN);
  const args: ExpressionNode[] = [];
  if (!p.check(TokenType.RPAREN)) {
    args.push(parseExpression(p));
    while (p.check(TokenType.COLON) || p.check(TokenType.COMMA)) {
      p.advance();
      args.push(parseExpression(p));
    }
  }
  p.expect(TokenType.RPAREN);
  return args;
}
