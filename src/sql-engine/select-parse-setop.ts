// Fullselect : opérations ensemblistes UNION / INTERSECT / EXCEPT entre SELECT, éventuellement entre parenthèses. Le texte est découpé sur les
// mots de niveau 0 (hors parenthèses) ; chaque opérande SELECT est analysé par parseSelect, les parenthèses sont ouvertes récursivement.
// INTERSECT s'applique avant UNION et EXCEPT, le reste de gauche à droite. ORDER BY / FETCH FIRST en fin de texte portent sur le résultat combiné.
import type { Query, SetOrderItem } from './select-ast';
import { tokenize } from './expression-tokens';
import type { Token } from './expression-tokens';
import { orderBy, fetchFirst, trailer, parseSelect } from './select-parse';
import { Cursor, isWord, refuse, restText } from './select-parse-cursor';
import { AnyColumn } from './select-run';
import { SqlError } from './types';

const SET_WORD = /^(UNION|INTERSECT|EXCEPT)$/i;
const TAIL_WORD = /^(ORDER|FETCH|FOR|WITH|OPTIMIZE)$/i;
const syntax = (text: string, near: string): never => { throw new SqlError(`Erreur de syntaxe SQL près de '${near}' : ${text}`, -104, '42601'); };

// Fullselect analysé ; null si le texte est un SELECT simple (aucune opération ensembliste ni parenthèse englobante)
export function parseFullselect(sql: string): Query | null {
  const text = sql.trim().replace(/;\s*$/, '');
  const tokens = tokenize(text);
  const query = build(text, tokens, 0, tokens.length);
  if (query) {
    const leaves = leavesOf(query);
    if (leaves.slice(1).some(leaf => leaf.stmt.into)) refuse("INTO dans un opérande autre que le premier d'un fullselect");
  }
  return query;
}

const leavesOf = (q: Query): Extract<Query, { kind: 'select' }>[] => q.kind === 'select' ? [q] : [...leavesOf(q.left), ...leavesOf(q.right)];

// Rang de la parenthèse fermante qui répond à l'ouvrante de rang `open`
function closing(tokens: Token[], open: number): number {
  let depth = 0;
  for (let i = open; i < tokens.length; i++) {
    if (tokens[i].kind === 'lparen') depth++;
    else if (tokens[i].kind === 'rparen' && --depth === 0) return i;
  }
  return -1;
}

const wordOf = (t: Token | undefined): string => t?.kind === 'word' ? t.value.toUpperCase() : '';

// Rangs, à profondeur 0 dans [from, to), des jetons qui satisfont `test`
function topLevel(tokens: Token[], from: number, to: number, test: (word: string) => boolean): number[] {
  const found: number[] = [];
  for (let i = from, depth = 0; i < to; i++) {
    const t = tokens[i];
    if (t.kind === 'lparen') depth++;
    else if (t.kind === 'rparen') depth--;
    else if (depth === 0 && t.kind === 'word' && test(t.value)) found.push(i);
  }
  return found;
}

function build(text: string, tokens: Token[], from: number, to: number): Query | null {
  if (from >= to) return null;
  const slice = (a: number, b: number): string => text.slice(tokens[a].start, tokens[b]?.start ?? text.length).trim();
  const ops = topLevel(tokens, from, to, w => SET_WORD.test(w));
  if (ops.length === 0) {
    // Parenthèses englobantes : « (fullselect) »
    if (tokens[from].kind !== 'lparen') return null;
    const close = closing(tokens, from);
    if (close < 0 || (close !== to - 1 && !/^(ORDER|FETCH)$/.test(wordOf(tokens[close + 1])))) return null;
    const inner = operand(text, tokens, from, close + 1);
    if (close === to - 1) return inner;
    // « (fullselect) ORDER BY ... » : le tri porte sur le résultat de l'opération entre parenthèses
    if (inner.kind === 'select' || inner.orderBy || inner.fetchFirst) return refuse('ORDER BY ou FETCH FIRST après une requête entre parenthèses qui n\'est pas une opération ensembliste');
    applyTail(text, tokens, close + 1, inner);
    return inner;
  }
  // Fin : après le dernier opérande (sa parenthèse fermante, ou le premier mot de fin de clause hors parenthèses)
  const lastStart = ops[ops.length - 1] + 1;
  let tailAt = to;
  if (tokens[lastStart]?.kind === 'lparen') tailAt = closing(tokens, lastStart) + 1 || to;
  else tailAt = topLevel(tokens, lastStart, to, w => TAIL_WORD.test(w))[0] ?? to;
  // Opérandes : [début, fin) de chacun, avec l'opérateur qui les précède (ALL / DISTINCT consommés)
  const parts: { op?: string; all: boolean; a: number; b: number }[] = [];
  let a = from;
  let pending: { op?: string; all: boolean } = { all: false };
  for (const p of [...ops, tailAt]) {
    parts.push({ ...pending, a, b: p });
    if (p === tailAt) break;
    const op = wordOf(tokens[p]);
    const mod = wordOf(tokens[p + 1]);
    const all = mod === 'ALL';
    if (op !== 'UNION' && all) refuse(`${op} ALL`);
    a = p + 1 + (mod === 'ALL' || mod === 'DISTINCT' ? 1 : 0);
    pending = { op, all };
  }
  const operands = parts.map(part => {
    if (part.b <= part.a) return syntax(text, tokens[part.a - 1] ? slice(part.a - 1, part.a) : '');
    if (tokens[part.a].kind === 'lparen' && closing(tokens, part.a) === part.b - 1) return operand(text, tokens, part.a, part.b);
    if (wordOf(tokens[part.a]) === 'VALUES') return refuse('VALUES (clause)');
    if (wordOf(tokens[part.a]) !== 'SELECT') return syntax(text, slice(part.a, part.a + 1));
    const bad = topLevel(tokens, part.a, part.b, w => /^(ORDER|FETCH)$/i.test(w))[0];
    if (bad !== undefined) syntax(text, slice(bad, bad + 1));
    return leaf(slice(part.a, part.b));
  });
  // INTERSECT d'abord, puis le reste de gauche à droite
  const terms: Query[] = [operands[0]];
  const rest: { op: string; all: boolean }[] = [];
  parts.slice(1).forEach((part, i) => {
    const right = operands[i + 1];
    if (part.op === 'INTERSECT') terms[terms.length - 1] = node('INTERSECT', false, terms[terms.length - 1], right);
    else { rest.push({ op: part.op!, all: part.all }); terms.push(right); }
  });
  let root = terms[0];
  rest.forEach((r, i) => { root = node(r.op as 'UNION' | 'EXCEPT', r.all, root, terms[i + 1]); });
  if (tailAt < to) applyTail(text, tokens, tailAt, root as Extract<Query, { kind: 'setop' }>);
  return root;
}

const node = (op: 'UNION' | 'INTERSECT' | 'EXCEPT', all: boolean, left: Query, right: Query): Query => ({ kind: 'setop', op, all, left, right });

const leaf = (sql: string): Query => ({ kind: 'select', sql, stmt: parseSelect(sql, new AnyColumn()) });

// « ( ... ) » : fullselect entre parenthèses, ou SELECT
function operand(text: string, tokens: Token[], open: number, to: number): Query {
  const innerText = text.slice(tokens[open + 1]?.start ?? text.length, tokens[to - 1].start).trim();
  const inner = tokenize(innerText);
  return build(innerText, inner, 0, inner.length) ?? (wordOf(inner[0]) === 'SELECT' ? leaf(innerText) : syntax(text, innerText.slice(0, 12)));
}

// ORDER BY (nom de colonne du résultat ou numéro), FETCH FIRST, puis fin sans effet
function applyTail(text: string, tokens: Token[], at: number, root: Extract<Query, { kind: 'setop' }>): void {
  const tail = text.slice(tokens[at].start).trim();
  const c: Cursor = { tokens: tokenize(tail), text: tail, pos: 0 };
  if (isWord(c, 'ORDER')) {
    c.pos++;
    const texts: string[] = [];
    root.orderBy = orderBy(c, texts).map((item, i): SetOrderItem => {
      if (item.ordinal !== undefined) return { ordinal: item.ordinal, descending: item.descending };
      if (item.expr.kind === 'column' && !item.expr.name.includes('.')) return { name: item.expr.name.toUpperCase(), descending: item.descending };
      return refuse(`ORDER BY '${texts[i]}' d'un opérateur ensembliste (seuls un nom de colonne du résultat ou un numéro sont acceptés)`);
    });
  }
  if (isWord(c, 'FETCH')) root.fetchFirst = fetchFirst(c);
  trailer(c);
  if (c.pos < c.tokens.length) refuse(`Clause '${restText(c)}'`);
}
