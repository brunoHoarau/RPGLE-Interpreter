// Analyseur d'instruction SELECT : descente récursive sur les jetons de expression-tokens.ts, les expressions étant lues par
// parseExpressionAt (même flux de jetons). Tout ce qui n'est pas géré est refusé (NotSupportedError), aux libellés du chemin texte.
import { NotSupportedError } from '../errors';
import { tokenize } from './expression-tokens';
import { parseExpressionAt } from './expression';
import type { SqlExpr } from './expression-types';
import type { IntoTarget } from './into';
import { selectNotes } from './select-ast';
import type { OrderItem, SelectItem, SelectStmt } from './select-ast';
import { CLAUSE_WORDS, Cursor, isKind, isWord, refuse, restText, syntaxError, takeName } from './select-parse-cursor';
import { parseFrom } from './select-parse-from';

export function parseSelect(sql: string, columns?: Set<string> | null): SelectStmt {
  const text = sql.trim().replace(/;\s*$/, '');
  const c: Cursor = { tokens: tokenize(text), text, pos: 0, columns };
  if (isWord(c, 'WITH')) refuse('WITH (expression de table commune)');
  if (!isWord(c, 'SELECT')) syntaxError(c, 'SELECT');
  const stmt = selectAt(c);
  if (c.pos < c.tokens.length) {
    const w = c.tokens[c.pos].kind === 'word' ? (c.tokens[c.pos] as { value: string }).value.toUpperCase() : '';
    if (/^(UNION|INTERSECT|EXCEPT)$/.test(w)) refuse(w);
    refuse(`Clause '${restText(c)}'`);
  }
  return stmt;
}

const expression = (c: Cursor): SqlExpr => {
  const { expr, end } = parseExpressionAt(c.tokens, c.text, c.pos, c.columns);
  c.pos = end;
  return expr;
};

// À partir du mot SELECT ; s'arrête à ')' ou à la fin des jetons
function selectAt(c: Cursor): SelectStmt {
  c.pos++;
  let distinct = false;
  if (isWord(c, 'DISTINCT')) { distinct = true; c.pos++; } else if (isWord(c, 'ALL')) c.pos++;
  const items = [selectItem(c)];
  while (isKind(c, 'comma')) { c.pos++; items.push(selectItem(c)); }
  const stmt: SelectStmt = { distinct, items, from: undefined as never };
  if (isWord(c, 'INTO')) { c.pos++; stmt.into = intoTargets(c); }
  if (!isWord(c, 'FROM')) refuse('SELECT sans FROM');
  c.pos++;
  stmt.from = parseFrom(c, selectAt0);
  if (isWord(c, 'INTO')) refuse('INTO après FROM');
  if (isWord(c, 'WHERE')) {
    c.pos++;
    const first = c.pos;
    stmt.where = expression(c);
    selectNotes.set(stmt, { whereText: c.text.slice(c.tokens[first]?.start ?? c.text.length, c.tokens[c.pos]?.start ?? c.text.length).trim() });
  }
  if (isWord(c, 'GROUP')) { c.pos++; stmt.groupBy = groupBy(c); }
  if (isWord(c, 'HAVING')) { c.pos++; stmt.having = expression(c); }
  if (isWord(c, 'ORDER')) { c.pos++; stmt.orderBy = orderBy(c); }
  if (isWord(c, 'FETCH')) stmt.fetchFirst = fetchFirst(c);
  const options = trailer(c);
  if (options.length > 0) stmt.options = options;
  return stmt;
}

const selectAt0 = (c: Cursor): SelectStmt => selectAt(c);

function selectItem(c: Cursor): SelectItem {
  const t = c.tokens[c.pos];
  if (t?.kind === 'op' && t.value === '*') { c.pos++; return { kind: 'star' }; }
  if (t?.kind === 'word' && /\.\*$/.test(t.value)) { c.pos++; return { kind: 'qualifiedStar', qualifier: t.value.slice(0, -2).toUpperCase() }; }
  if (t?.kind === 'word' && CLAUSE_WORDS.test(t.value)) syntaxError(c, "élément de la liste du SELECT");
  const expr = expression(c);
  const item: SelectItem = { kind: 'expr', expr };
  const notes = t?.kind === 'lparen' && expr.kind === 'column' ? { paren: true as const } : {};
  const next = c.tokens[c.pos];
  if (isWord(c, 'AS')) { c.pos++; item.alias = takeName(c, "nom d'alias"); }
  else if (next?.kind === 'word' && !next.value.includes('.') && !CLAUSE_WORDS.test(next.value)) { item.alias = takeName(c, "nom d'alias"); Object.assign(notes, { noAs: true }); }
  if (Object.keys(notes).length > 0) selectNotes.set(item, notes);
  return item;
}

// :variable [[INDICATOR] :indicateur] {, ...}
function intoTargets(c: Cursor): IntoTarget[] {
  const targets: IntoTarget[] = [];
  for (;;) {
    const t = c.tokens[c.pos];
    if (t?.kind !== 'host') return refuse(`INTO '${restText(c).split(/\s+FROM\b/i)[0].split(',')[0].trim()}'`);
    c.pos++;
    if (isWord(c, 'INDICATOR')) c.pos++;
    const ind = c.tokens[c.pos];
    if (ind?.kind === 'host') c.pos++;
    targets.push({ name: t.name.toLowerCase(), indicator: ind?.kind === 'host' ? ind.name.toLowerCase() : undefined });
    if (!isKind(c, 'comma')) return targets;
    c.pos++;
  }
}

function groupBy(c: Cursor): SqlExpr[] {
  if (!isWord(c, 'BY')) syntaxError(c, 'BY');
  c.pos++;
  if (/^(ROLLUP|CUBE|GROUPING)$/i.test((c.tokens[c.pos] as { value?: string }).value ?? '')) refuse(`GROUP BY ${(c.tokens[c.pos] as { value: string }).value.toUpperCase()}`);
  const list = [expression(c)];
  while (isKind(c, 'comma')) { c.pos++; list.push(expression(c)); }
  return list;
}

function orderBy(c: Cursor): OrderItem[] {
  if (!isWord(c, 'BY')) refuse(`Clause '${restText(c, c.pos - 1)}'`);
  c.pos++;
  const items: OrderItem[] = [];
  for (;;) {
    const first = c.pos;
    const expr = expression(c);
    let descending = false;
    if (isWord(c, 'ASC')) c.pos++;
    else if (isWord(c, 'DESC')) { descending = true; c.pos++; }
    if (isWord(c, 'NULLS')) {
      const last = c.pos + 1;
      const end = c.tokens[last + 1]?.start ?? c.text.length;
      refuse(`ORDER BY '${c.text.slice(c.tokens[first].start, end).trim()}' (NULLS FIRST / NULLS LAST)`);
    }
    const ordinal = expr.kind === 'literal' && c.pos - first <= 2 && c.tokens[first].kind === 'number' && /^\d+$/.test(expr.numText ?? '');
    items.push(ordinal ? { ordinal: Number((expr as { value: number }).value), descending } : { expr, descending });
    if (!isKind(c, 'comma')) return items;
    c.pos++;
  }
}

// FETCH FIRST [n] ROW|ROWS ONLY
function fetchFirst(c: Cursor): number {
  const start = c.pos;
  const bad = (): never => refuse(`Clause '${restText(c, start)}'`);
  c.pos++;
  if (!isWord(c, 'FIRST')) bad();
  c.pos++;
  let n = 1;
  const t = c.tokens[c.pos];
  if (t?.kind === 'number') {
    if (!/^\d+$/.test(t.text)) bad();
    n = t.value;
    c.pos++;
  }
  if (!isWord(c, 'ROW') && !isWord(c, 'ROWS')) bad();
  c.pos++;
  if (!isWord(c, 'ONLY')) bad();
  c.pos++;
  if (n < 1) throw new NotSupportedError(`FETCH FIRST ${n} ROWS ONLY`);
  return n;
}

// Fin sans effet : FOR READ|FETCH ONLY, OPTIMIZE FOR n ROW[S], WITH NC|UR|CS|RS|RR (dans n'importe quel ordre)
function trailer(c: Cursor): string[] {
  const options: string[] = [];
  for (;;) {
    const start = c.pos;
    const bad = (): never => refuse(`Clause '${restText(c, start)}'`);
    if (isWord(c, 'FOR')) {
      c.pos++;
      if (isWord(c, 'UPDATE')) refuse('FOR UPDATE (mise à jour positionnée)');
      if (!(isWord(c, 'READ') || isWord(c, 'FETCH')) || !isWord(c, 'ONLY', 1)) bad();
      options.push(`FOR ${(c.tokens[c.pos] as { value: string }).value.toUpperCase()} ONLY`);
      c.pos += 2;
    } else if (isWord(c, 'OPTIMIZE')) {
      c.pos++;
      const n = c.tokens[c.pos + 1];
      if (!isWord(c, 'FOR') || n?.kind !== 'number' || !/^\d+$/.test(n.text) || !(isWord(c, 'ROW', 2) || isWord(c, 'ROWS', 2))) bad();
      options.push(`OPTIMIZE FOR ${(n as { text: string }).text} ROWS`);
      c.pos += 3;
    } else if (isWord(c, 'WITH')) {
      c.pos++;
      const level = c.tokens[c.pos];
      if (level?.kind !== 'word' || !/^(NC|UR|CS|RS|RR)$/i.test(level.value)) bad();
      options.push(`WITH ${(level as { value: string }).value.toUpperCase()}`);
      c.pos++;
    } else return options;
  }
}
