// Analyseur unique d'expressions SQL : texte → arbre (AST) pur, sans évaluation ni accès aux lignes.
// Précédence (du plus prioritaire) : primaire, signe unaire, * /, + - ||, comparaisons et prédicats, NOT, AND, OR.
import { NotSupportedError } from '../errors';
import type { DataTypeNode } from '../types';
import { isReservedSqlWord } from './reserved';
import type { SqlType } from './expr-type';
import { parseTargetType } from './cast-type';

export type SqlExpr =
  | { kind: 'literal'; value: string | number | null; numText?: string }   // numText : texte d'un littéral numérique (précision et échelle)
  | { kind: 'column'; name: string; sqlType?: SqlType }
  | { kind: 'host'; name: string; sqlType?: SqlType }   // sqlType : type posé avant l'évaluation (length.ts)
  | { kind: 'unary'; op: '+' | '-'; operand: SqlExpr }
  | { kind: 'binary'; op: string; left: SqlExpr; right: SqlExpr }   // + - * / || = <> != < > <= >= and or
  | { kind: 'not'; operand: SqlExpr }
  | CallExpr
  | { kind: 'isNull'; operand: SqlExpr; negated: boolean }
  | { kind: 'distinct'; left: SqlExpr; right: SqlExpr; negated: boolean }   // IS [NOT] DISTINCT FROM : jamais inconnu, deux nuls sont égaux
  | { kind: 'like'; operand: SqlExpr; pattern: SqlExpr; escape?: SqlExpr; negated: boolean }
  | { kind: 'in'; operand: SqlExpr; list: SqlExpr[]; negated: boolean; sub?: Subquery }   // list vide quand sub est présent
  | { kind: 'subquery'; sub: Subquery }                                                      // sous-requête scalaire
  | { kind: 'exists'; sub: Subquery }
  | { kind: 'quantified'; op: string; quant: 'ANY' | 'ALL'; left: SqlExpr; sub: Subquery }
  | { kind: 'between'; operand: SqlExpr; low: SqlExpr; high: SqlExpr; negated: boolean }
  | { kind: 'case'; operand?: SqlExpr; whens: { when: SqlExpr; then: SqlExpr }[]; else?: SqlExpr };   // CASE recherché (sans operand) ou simple

// Sous-requête non corrélée : texte conservé tel quel, exécuté une fois par subquery.ts qui remplit `values` (première colonne, ou une valeur par ligne pour EXISTS)
export type Subquery = { sql: string; values?: (string | number | boolean | null)[]; bind?: (row: any) => (string | number | boolean | null)[] };   // bind : sous-requête corrélée, recalculée pour chaque ligne externe

export type CallExpr = { kind: 'call'; name: string; args: SqlExpr[]; trimMode?: 'BOTH' | 'LEADING' | 'TRAILING'; trimChar?: SqlExpr; hexType?: DataTypeNode; castType?: SqlType };

type Token = { start?: number } & (
  | { kind: 'string'; value: string }
  | { kind: 'number'; value: number; text: string }
  | { kind: 'host'; name: string }
  | { kind: 'word'; value: string }
  | { kind: 'op'; value: string }
  | { kind: 'lparen' }
  | { kind: 'rparen' }
  | { kind: 'comma' });

function tokenize(text: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < text.length) {
    const rest = text.slice(i);
    const ch = text[i];
    const before = tokens.length;
    const startAt = i;
    let m: RegExpMatchArray | null;
    if (/\s/.test(ch)) {
      i++;
    } else if (ch === "'") {
      let value = '';
      i++;
      while (true) {
        if (i >= text.length) throw new Error(`Chaîne non terminée dans l'expression SQL : ${text}`);
        if (text[i] === "'") {
          if (text[i + 1] === "'") { value += "'"; i += 2; continue; }
          i++;
          break;
        }
        value += text[i++];
      }
      tokens.push({ kind: 'string', value });
    } else if ((m = rest.match(/^\d+(?:\.\d*)?|^\.\d+/))) {
      tokens.push({ kind: 'number', value: Number(m[0]), text: m[0] });
      i += m[0].length;
    } else if ((m = rest.match(/^:([A-Za-z_$#@][\w$#@]*(?:\.[\w$#@]+)?)/))) {
      tokens.push({ kind: 'host', name: m[1] });
      i += m[0].length;
    } else if (rest.startsWith('--')) {
      throw new NotSupportedError(`Commentaire SQL dans l'expression : ${text}`);   // jamais lu comme deux signes moins
    } else if ((m = rest.match(/^(<=|>=|<>|!=|\|\||=|<|>|\+|-|\*|\/)/))) {
      tokens.push({ kind: 'op', value: m[0] });
      i += m[0].length;
    } else if (ch === '(') {
      tokens.push({ kind: 'lparen' });
      i++;
    } else if (ch === ')') {
      tokens.push({ kind: 'rparen' });
      i++;
    } else if (ch === ',') {
      tokens.push({ kind: 'comma' });
      i++;
    } else if ((m = rest.match(/^[A-Za-z_][\w$#@]*(?:\.(?:[A-Za-z_][\w$#@]*|\*))?/))) {   // corr.col et corr.* : lisibles surtout dans une sous-requête (texte conservé)
      tokens.push({ kind: 'word', value: m[0] });
      i += m[0].length;
    } else {
      throw new NotSupportedError(`Caractère '${ch}' dans l'expression SQL : ${text}`);
    }
    if (tokens.length > before) tokens[before].start = startAt;
  }
  return tokens;
}

const COMPARISONS = new Set(['=', '<>', '!=', '<', '>', '<=', '>=']);
const NOT_COLUMN = new Set(['AND', 'OR', 'NOT', 'IS', 'LIKE', 'IN', 'BETWEEN', 'ESCAPE', 'WHEN', 'THEN', 'ELSE', 'END']);
const TRIM_MODES = ['BOTH', 'LEADING', 'TRAILING'] as const;

// `columns` (noms en majuscules) distingue une colonne nommée DATE ou USER d'un registre spécial
export function parseExpression(text: string, columns?: Set<string> | null): SqlExpr {
  const tokens = tokenize(text);
  let pos = 0;

  const peek = () => tokens[pos];
  const isWord = (w: string) => {
    const t = peek();
    return t?.kind === 'word' && t.value.toUpperCase() === w;
  };
  const isOp = (v: string) => {
    const t = peek();
    return t?.kind === 'op' && t.value === v;
  };
  const unsupported = (): never => {
    const t = peek();
    const near = !t ? 'fin' : t.kind === 'lparen' ? "'('" : t.kind === 'rparen' ? "')'" : t.kind === 'comma' ? "','"
      : t.kind === 'host' ? `':${t.name}'` : `'${t.value}'`;
    throw new NotSupportedError(`Expression SQL près de ${near} : ${text}`);
  };
  const expect = (kind: 'lparen' | 'rparen') => {
    if (peek()?.kind !== kind) unsupported();
    pos++;
  };
  // À la parenthèse ouvrante d'un (SELECT ...) : renvoie le texte de la sous-requête et se place après la parenthèse fermante
  const isSelectAhead = () => {
    const next = tokens[pos + 1];
    return peek()?.kind === 'lparen' && next?.kind === 'word' && next.value.toUpperCase() === 'SELECT';
  };
  const takeSubquery = (): Subquery => {
    const from = tokens[pos + 1].start!;
    let depth = 0;
    for (let i = pos; i < tokens.length; i++) {
      if (tokens[i].kind === 'lparen') depth++;
      if (tokens[i].kind === 'rparen' && --depth === 0) {
        pos = i + 1;
        return { sql: text.slice(from, tokens[i].start).trim() };
      }
    }
    return unsupported();
  };
  const takeOp = () => (tokens[pos++] as { value: string }).value;

  function parseOr(): SqlExpr {
    let left = parseAnd();
    while (isWord('OR')) {
      pos++;
      left = { kind: 'binary', op: 'or', left, right: parseAnd() };
    }
    return left;
  }

  function parseAnd(): SqlExpr {
    let left = parseNot();
    while (isWord('AND')) {
      pos++;
      left = { kind: 'binary', op: 'and', left, right: parseNot() };
    }
    return left;
  }

  function parseNot(): SqlExpr {
    if (isWord('NOT')) {
      pos++;
      return { kind: 'not', operand: parseNot() };
    }
    return parsePredicate();
  }

  function parsePredicate(): SqlExpr {
    const left = parseAdditive();
    if (isWord('IS')) {
      pos++;
      const negated = isWord('NOT');
      if (negated) pos++;
      if (isWord('DISTINCT')) {
        pos++;
        if (!isWord('FROM')) unsupported();
        pos++;
        return { kind: 'distinct', left, right: parseAdditive(), negated };
      }
      if (!isWord('NULL')) unsupported();
      pos++;
      return { kind: 'isNull', operand: left, negated };
    }
    const negated = isWord('NOT');
    if (negated) pos++;
    if (isWord('LIKE')) {
      pos++;
      const pattern = parseAdditive();
      let escape: SqlExpr | undefined;
      if (isWord('ESCAPE')) {
        pos++;
        escape = parseAdditive();
      }
      return { kind: 'like', operand: left, pattern, escape, negated };
    }
    if (isWord('IN')) {
      pos++;
      if (isSelectAhead()) return { kind: 'in', operand: left, list: [], negated, sub: takeSubquery() };
      expect('lparen');
      const list = [parseAdditive()];
      while (peek()?.kind === 'comma') {
        pos++;
        list.push(parseAdditive());
      }
      expect('rparen');
      return { kind: 'in', operand: left, list, negated };
    }
    if (isWord('BETWEEN')) {
      pos++;
      const low = parseAdditive();
      if (!isWord('AND')) unsupported();
      pos++;
      return { kind: 'between', operand: left, low, high: parseAdditive(), negated };
    }
    if (negated) unsupported();
    const t = peek();
    if (t?.kind === 'op' && COMPARISONS.has(t.value)) {
      pos++;
      const quant = isWord('ANY') || isWord('SOME') ? 'ANY' : isWord('ALL') ? 'ALL' : undefined;
      if (quant && tokens[pos + 1]?.kind === 'lparen') {
        pos++;
        if (!isSelectAhead()) unsupported();
        return { kind: 'quantified', op: t.value, quant, left, sub: takeSubquery() };
      }
      return { kind: 'binary', op: t.value, left, right: parseAdditive() };
    }
    return left;
  }

  function parseAdditive(): SqlExpr {
    let left = parseMultiplicative();
    while (isOp('+') || isOp('-') || isOp('||')) {
      const op = takeOp();
      left = { kind: 'binary', op, left, right: parseMultiplicative() };
    }
    return left;
  }

  function parseMultiplicative(): SqlExpr {
    let left = parseUnary();
    while (isOp('*') || isOp('/')) {
      const op = takeOp();
      left = { kind: 'binary', op, left, right: parseUnary() };
    }
    return left;
  }

  function parseUnary(): SqlExpr {
    if (isOp('+') || isOp('-')) {
      const op = takeOp() as '+' | '-';
      return { kind: 'unary', op, operand: parseUnary() };
    }
    return parsePrimary();
  }

  // TRIM([BOTH | LEADING | TRAILING] [car] FROM expr) ou TRIM(expr)
  function parseTrim(): CallExpr {
    let trimMode: CallExpr['trimMode'];
    for (const mode of TRIM_MODES) {
      if (isWord(mode)) {
        trimMode = mode;
        pos++;
        break;
      }
    }
    let first: SqlExpr | undefined;
    if (!isWord('FROM')) first = parseAdditive();
    if (!isWord('FROM')) {
      if (trimMode || !first) unsupported();
      return { kind: 'call', name: 'TRIM', args: [first!] };
    }
    pos++;
    const call: CallExpr = { kind: 'call', name: 'TRIM', args: [parseAdditive()] };
    if (trimMode) call.trimMode = trimMode;
    if (first) call.trimChar = first;
    return call;
  }

  // CASE [expr] WHEN ... THEN ... [WHEN ...] [ELSE ...] END
  function parseCase(): SqlExpr {
    pos++;
    const node: SqlExpr & { kind: 'case' } = { kind: 'case', whens: [] };
    if (!isWord('WHEN')) node.operand = parseOr();
    while (isWord('WHEN')) {
      pos++;
      const when = parseOr();
      if (!isWord('THEN')) unsupported();
      pos++;
      node.whens.push({ when, then: parseOr() });
    }
    if (node.whens.length === 0) unsupported();
    if (isWord('ELSE')) {
      pos++;
      node.else = parseOr();
    }
    if (!isWord('END')) unsupported();
    pos++;
    return node;
  }

  function parseCall(name: string): SqlExpr {
    pos += 2;
    let call: CallExpr;
    if (name === 'TRIM') {
      call = parseTrim();
    } else if (name === 'STRIP') {
      // STRIP(x[, B|BOTH|L|LEADING|T|TRAILING[, caractère]]) = TRIM
      call = { kind: 'call', name: 'TRIM', args: [parseOr()] };
      if (peek()?.kind === 'comma') {
        pos++;
        const mode = TRIM_MODES.find(m => isWord(m) || isWord(m[0]));
        if (!mode) unsupported();
        call.trimMode = mode;
        pos++;
        if (peek()?.kind === 'comma') { pos++; call.trimChar = parseOr(); }
      }
    } else if (name === 'CAST') {
      const arg = parseOr();
      if (!isWord('AS')) unsupported();
      pos++;
      call = { kind: 'call', name, args: [arg], castType: parseTargetType(peek, () => { pos++; }, unsupported) };
    } else {
      const args: SqlExpr[] = [];
      if (peek()?.kind !== 'rparen') {
        args.push(parseOr());
        while (peek()?.kind === 'comma') {
          pos++;
          args.push(parseOr());
        }
      }
      call = { kind: 'call', name, args };
    }
    expect('rparen');
    return call;
  }

  function parsePrimary(): SqlExpr {
    const t = peek();
    if (!t) return unsupported();
    if (t.kind === 'string' || t.kind === 'number') {
      pos++;
      return t.kind === 'number' ? { kind: 'literal', value: t.value, numText: t.text } : { kind: 'literal', value: t.value };
    }
    if (t.kind === 'host') {
      pos++;
      return { kind: 'host', name: t.name };
    }
    if (isSelectAhead()) return { kind: 'subquery', sub: takeSubquery() };
    if (t.kind === 'lparen') {
      pos++;
      const inner = parseOr();
      expect('rparen');
      return inner;
    }
    if (t.kind === 'word' && !NOT_COLUMN.has(t.value.toUpperCase())) {
      const name = t.value.toUpperCase();
      if (name === 'NULL') {
        pos++;
        return { kind: 'literal', value: null };
      }
      if (name === 'EXISTS' && tokens[pos + 1]?.kind === 'lparen') {
        pos++;
        if (!isSelectAhead()) unsupported();
        return { kind: 'exists', sub: takeSubquery() };
      }
      if (tokens[pos + 1]?.kind === 'lparen') return parseCall(name);
      if (name === 'CASE') return parseCase();
      // CASE, CAST, CURRENT DATE, SELECT... : constructions hors périmètre
      if (isReservedSqlWord(name, columns)) unsupported();
      pos++;
      return { kind: 'column', name };
    }
    return unsupported();
  }

  const expr = parseOr();
  if (pos < tokens.length) unsupported();
  return expr;
}

// Sous-expressions directes d'un nœud (pour parcourir l'arbre)
export function childrenOf(e: SqlExpr): SqlExpr[] {
  switch (e.kind) {
    case 'unary': case 'not': case 'isNull': return [e.operand];
    case 'binary': case 'distinct': return [e.left, e.right];
    case 'call': return e.trimChar ? [...e.args, e.trimChar] : e.args;
    case 'like': return e.escape ? [e.operand, e.pattern, e.escape] : [e.operand, e.pattern];
    case 'in': return [e.operand, ...e.list];
    case 'quantified': return [e.left];
    case 'between': return [e.operand, e.low, e.high];
    case 'case': return [...(e.operand ? [e.operand] : []), ...e.whens.flatMap(w => [w.when, w.then]), ...(e.else ? [e.else] : [])];
    default: return [];
  }
}
