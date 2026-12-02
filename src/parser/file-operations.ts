// Opérations de fichier (READ, CHAIN, WRITE...) : analyse de l'instruction
import { Token, TokenType, FileOperationNode, ExpressionNode } from '../types';
import { ParserState } from './state';
import { READ_OPERATIONS, KEYED_OPERATIONS, unsupported, COMPOUND_OPERATORS } from './constants';
import { parseCallArguments, checkWritable } from './statements/assignment';
import { parseExpression } from './expressions/operators';

// Opérations qui acceptent une structure de données résultat (read f ds, write fmt ds...)
const RESULT_DS_OPERATIONS = new Set(['read', 'readp', 'reade', 'readpe', 'chain', 'write', 'update']);

// Un fichier doit avoir été déclaré. Pour une opération, le nom peut être un format
// (connu à l'exécution) : l'erreur n'est levée qu'en l'absence de tout DCL-F.
export function requireFile(p: ParserState, name: string, line: number, strict: boolean): void {
  if (strict ? !p.fileNames.has(name.toUpperCase()) : p.fileNames.size === 0) {
    throw new Error(`Fichier ${name.toUpperCase()} non déclaré (ligne ${line})`);
  }
}

// Après un mot d'opération de fichier : est-ce un nom de variable ou de procédure (x = 1, p(a), p;) ?
export function isFileKeywordNameUse(p: ParserState): boolean {
  const next = p.peekNext();
  if (!next) return false;
  if (next.type === TokenType.EQUALS || next.type === TokenType.DOT || next.type === TokenType.SEMICOLON ||
      COMPOUND_OPERATORS.has(next.type)) return true;
  if (next.type !== TokenType.LPAREN) return false;
  // (...) suivi d'un opérande : opération avec extenseur ou clé ; sinon appel
  let depth = 0;
  let i = p.pos + 1;
  for (; i < p.tokens.length; i++) {
    const t = p.tokens[i].type;
    if (t === TokenType.LPAREN) depth++;
    else if (t === TokenType.RPAREN && --depth === 0) break;
    else if (t === TokenType.EOF || t === TokenType.SEMICOLON) return true;
  }
  const after = p.tokens[i + 1];
  return !after || after.type === TokenType.SEMICOLON || after.type === TokenType.EQUALS ||
         after.type === TokenType.DOT || COMPOUND_OPERATORS.has(after.type);
}

// EXFMT format ; : ni clé, ni extenseur, ni structure de données résultat
function parseExfmt(p: ParserState, opToken: Token): FileOperationNode {
  if (!p.check(TokenType.IDENTIFIER) || p.peekNext()?.type !== TokenType.SEMICOLON) {
    throw unsupported('EXFMT avec une clé, un extenseur ou un opérande de plus (seul EXFMT format; est supporté)', opToken);
  }
  const fileToken = p.advance();
  p.advance();
  requireFile(p, fileToken.value, fileToken.line, false);
  return { type: 'FileOperation', operation: 'exfmt', file: fileToken.value, line: opToken.line };
}

// READ f ; READE clé f ; CHAIN clé f ; SETLL clé f ; OPEN f ; CLOSE f ...
export function parseFileOperation(p: ParserState): FileOperationNode {
  const opToken = p.advance();
  const operation = opToken.value.toLowerCase() as FileOperationNode['operation'];
  const opName = operation.toUpperCase();
  if (operation === 'exfmt') return parseExfmt(p, opToken);
  let keyed = KEYED_OPERATIONS.has(operation);
  // DELETE [clé] fichier : la clé est facultative
  if (operation === 'delete') {
    const next = p.peekNext();
    keyed = !(p.check(TokenType.IDENTIFIER) && next?.type === TokenType.SEMICOLON);
  }

  // Extenseur (E), (N)... : collé au code opération. Avec un blanc, c'est la liste de clé.
  // Convention du lexer : la colonne d'un mot est celle de sa fin, celle d'une parenthèse celle de son début ;
  // une parenthèse collée au mot a donc la même colonne que lui.
  let extender: FileOperationNode['extender'];
  const paren = p.peek();
  if (paren.type === TokenType.LPAREN &&
      (!keyed || (paren.line === opToken.line && paren.column === opToken.column))) {
    const { text, end } = p.parenText();
    // E et N, dans n'importe quel ordre, une fois chacune ; N seulement sur les lectures
    const letters = text.toLowerCase();
    const valid = p.tokens[end]?.type === TokenType.RPAREN && letters.length > 0 && /^[en]+$/.test(letters) &&
      new Set(letters).size === letters.length &&
      (!letters.includes('n') || (READ_OPERATIONS.has(operation) && operation !== 'setll' && operation !== 'setgt'));
    if (!valid) throw unsupported(`L'extenseur (${text.toUpperCase()}) de ${opName}`, opToken);
    extender = { error: letters.includes('e'), noLock: letters.includes('n') };
    p.pos = end + 1;
    // DELETE [clé] fichier : la présence d'une clé se juge après l'extenseur
    if (operation === 'delete') keyed = !(p.check(TokenType.IDENTIFIER) && p.peekNext()?.type === TokenType.SEMICOLON);
  }
  // READE / READPE sans clé : clé du dernier enregistrement lu
  let lastKey = false;
  if ((operation === 'reade' || operation === 'readpe') && p.check(TokenType.IDENTIFIER) && p.peekNext()?.type === TokenType.SEMICOLON) {
    keyed = false;
    lastKey = true;
  }

  let key: ExpressionNode[] | undefined;
  let special: 'start' | 'end' | undefined;
  let kds: FileOperationNode['kds'];
  if (keyed) {
    if (p.check(TokenType.SEMICOLON)) throw unsupported(`${opName} sans clé`, opToken);
    const specials = ['*start', '*end', '*loval', '*hival'];
    if (isBuiltinAt(p, '%kds')) {
      kds = parseKds(p);
    } else if (p.check(TokenType.SPECIAL_VALUE) && specials.includes(p.peek().value.toLowerCase())) {
      const token = p.advance();
      if (operation !== 'setll' && operation !== 'setgt') throw unsupported(`${token.value.toUpperCase()} avec ${opName}`, token);
      special = ['*start', '*loval'].includes(token.value.toLowerCase()) ? 'start' : 'end';
    } else if (p.check(TokenType.LPAREN)) {
      key = parseCallArguments(p);
      if (key.length === 0) throw new Error(`Clé de ${opName} vide (ligne ${opToken.line})`);
    } else {
      key = [parseExpression(p)];
    }
    if (p.check(TokenType.SEMICOLON)) throw unsupported(`${opName} sans clé`, opToken);
  }

  const fileToken = p.expectName();
  let qualifier: string | undefined;
  if (p.check(TokenType.DOT)) {   // fichier.format (fichier QUALIFIED)
    p.advance();
    qualifier = fileToken.value;
    fileToken.value = `${fileToken.value}.${p.expectName().value}`;
  }
  let resultDs: string | undefined;
  let fields: string[] | undefined;
  if (!p.check(TokenType.SEMICOLON)) {
    // %FIELDS : dernier opérande de UPDATE ; sinon la structure de données résultat
    if (!isBuiltinAt(p, '%fields')) {
      if (!RESULT_DS_OPERATIONS.has(operation)) {
        throw unsupported(`${opName} avec un opérande de plus (structure de données résultat)`, p.peek());
      }
      const dsToken = p.peek();
      resultDs = parseDsOperand(p);
      // La lecture écrit dans la DS résultat : même refus qu'une affectation (WRITE / UPDATE la lisent seulement)
      if (operation !== 'write' && operation !== 'update') checkWritable(p, resultDs, dsToken.line);
    }
    if (isBuiltinAt(p, '%fields')) {
      if (operation !== 'update') throw new Error(`%FIELDS n'est permis qu'avec UPDATE, pas avec ${opName} (ligne ${p.peek().line})`);
      fields = parseFields(p);
    }
    if (!p.check(TokenType.SEMICOLON)) {
      throw unsupported(`${opName} avec un opérande de plus`, p.peek());
    }
  }
  p.advance();
  requireFile(p, qualifier ?? fileToken.value, fileToken.line, false);
  if (READ_OPERATIONS.has(operation)) {
    const usage = p.fileUsage.get((qualifier ?? fileToken.value).toUpperCase());
    if (usage && !usage.input) {
      throw new Error(`Fichier ${fileToken.value.toUpperCase()} ouvert en sortie seule : ${opName} impossible (ligne ${opToken.line})`);
    }
  }

  const node: FileOperationNode = { type: 'FileOperation', operation, file: fileToken.value, line: opToken.line };
  if (key) node.key = key;
  if (kds) node.kds = kds;
  if (resultDs) node.resultDs = resultDs;
  if (fields) node.fields = fields;
  if (special) node.special = special;
  if (lastKey) node.lastKey = true;
  if (extender) node.extender = extender;
  return node;
}

function isBuiltinAt(p: ParserState, name: string): boolean {
  return p.check(TokenType.BUILTIN) && p.peek().value.toLowerCase() === name;
}

// Nom d'une structure de données déclarée avant (forme simple, sans qualification)
function parseDsOperand(p: ParserState): string {
  const token = p.expectName();
  if (p.check(TokenType.DOT)) throw unsupported(`Structure de données qualifiée ${token.value}.… comme opérande`, token);
  if (p.arrayNames.get(token.value.toLowerCase())?.ds) throw unsupported(`Tableau de structures de données ${token.value.toUpperCase()} comme opérande d'une opération de fichier`, token);
  if (!p.dsInfo.has(token.value.toLowerCase())) {
    throw new Error(`${token.value.toUpperCase()} n'est pas une structure de données déclarée avant (ligne ${token.line})`);
  }
  return token.value;
}

// %KDS(ds {: n}) : n est un entier littéral ou une constante nommée, au moins 1
function parseKds(p: ParserState): NonNullable<FileOperationNode['kds']> {
  p.advance();
  p.expect(TokenType.LPAREN);
  const kds: NonNullable<FileOperationNode['kds']> = { ds: parseDsOperand(p) };
  if (p.check(TokenType.COLON)) {
    p.advance();
    const token = p.advance();
    const fail = () => new Error(`%KDS : le nombre de clés doit être un entier supérieur à 0 littéral ou une constante nommée (ligne ${token.line})`);
    if (token.type === TokenType.NUMBER) {
      if (!/^[0-9]+$/.test(token.value) || parseInt(token.value) < 1) throw fail();
      kds.count = { type: 'Expression', value: parseInt(token.value), valueType: 'number' };
    } else {
      const constant = p.constants.get(token.value.toLowerCase());
      if (token.type !== TokenType.IDENTIFIER || !constant || constant.valueType !== 'number'
          || !Number.isInteger(constant.value) || constant.value < 1) throw fail();
      kds.count = { type: 'Expression', value: token.value, valueType: 'identifier' };
    }
    if (!p.check(TokenType.RPAREN)) throw fail();
  }
  p.expect(TokenType.RPAREN);
  return kds;
}

// %FIELDS(a : b : ds.c) : noms en minuscules, tels qu'écrits
function parseFields(p: ParserState): string[] {
  const keyword = p.advance();
  p.expect(TokenType.LPAREN);
  const names: string[] = [];
  while (!p.check(TokenType.RPAREN) && !p.isAtEnd()) {
    let name = p.expectName().value;
    while (p.check(TokenType.DOT)) {
      p.advance();
      name += '.' + p.expectName().value;
    }
    names.push(name.toLowerCase());
    if (p.check(TokenType.COLON)) p.advance(); else break;
  }
  p.expect(TokenType.RPAREN);
  if (names.length === 0) throw new Error(`%FIELDS sans zone (ligne ${keyword.line})`);
  return names;
}
