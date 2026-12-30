// Clause FROM d'un SELECT : tables, alias, tables dérivées, jointures (chaînées, imbriquées, entre parenthèses).
import type { FromItem, JoinType, SelectStmt } from './select-ast';
import { parseExpressionAt } from './expression';
import { CLAUSE_WORDS, Cursor, expectKind, isKind, isWord, refuse, restText, syntaxError, takeName, wordAt } from './select-parse-cursor';

export type SelectParser = (c: Cursor) => SelectStmt;   // analyse un SELECT à partir du jeton courant (s'arrête avant ')' ou à la fin)

export function parseFrom(c: Cursor, parseSelect: SelectParser): FromItem {
  let left = parseJoined(c, parseSelect, c.fromStart ?? c.pos);
  while (isKind(c, 'comma')) {   // virgule : jointure croisée
    const at = c.pos++;
    left = { kind: 'join', type: 'CROSS', left, right: parseJoined(c, parseSelect, at) };
  }
  return left;
}

// tableRef { joinOp tableRef [condition] }
// at : rang du jeton d'où part le texte cité par le refus d'une jointure entre parenthèses (début du FROM, ou opérateur de la jointure)
function parseJoined(c: Cursor, parseSelect: SelectParser, at: number): FromItem {
  let left = parseRef(c, parseSelect, at);
  for (let opAt = c.pos, type = joinType(c); type; opAt = c.pos, type = joinType(c)) left = joinTail(c, parseSelect, left, type, opAt);
  return left;
}

// Après l'opérateur de jointure : table de droite (éventuellement elle-même jointe, a JOIN b JOIN c ON .. ON ..) puis ON / USING
function joinTail(c: Cursor, parseSelect: SelectParser, left: FromItem, type: JoinType, at: number): FromItem {
  let right = parseRef(c, parseSelect, at);
  if (type === 'CROSS') return { kind: 'join', type, left, right };
  for (let opAt = c.pos, inner = joinType(c); inner; opAt = c.pos, inner = joinType(c)) {
    c.unsupported ??= 'JOIN sans condition ON ni USING';   // jointure imbriquée à droite : analysée, mais refusée à l'exécution
    right = joinTail(c, parseSelect, right, inner, opAt);
  }
  if (isWord(c, 'ON')) {
    c.pos++;
    const { expr, end } = parseExpressionAt(c.tokens, c.text, c.pos, c.columns);
    c.pos = end;
    return { kind: 'join', type, left, right, on: expr };
  }
  if (isWord(c, 'USING')) {
    c.pos++;
    expectKind(c, 'lparen');
    const using = [takeName(c, 'nom de colonne')];
    while (isKind(c, 'comma')) { c.pos++; using.push(takeName(c, 'nom de colonne')); }
    expectKind(c, 'rparen');
    return { kind: 'join', type, left, right, using };
  }
  return refuse('JOIN sans condition ON ni USING');
}

// Lit l'opérateur de jointure s'il y en a un (consommé) ; refuse ceux qui ne sont pas gérés
function joinType(c: Cursor): JoinType | undefined {
  const w = wordAt(c);
  if (w === 'JOIN') { c.pos++; return 'INNER'; }
  if (w === 'CROSS' && isWord(c, 'JOIN', 1)) { c.pos += 2; return 'CROSS'; }
  if (w === 'INNER' && isWord(c, 'JOIN', 1)) { c.pos += 2; return 'INNER'; }
  if (w === 'LEFT' || w === 'RIGHT' || w === 'FULL') {
    const outer = isWord(c, 'OUTER', 1) ? 1 : 0;
    if (isWord(c, 'EXCEPTION', 1)) return refuse(`${w} EXCEPTION JOIN`);
    if (!isWord(c, 'JOIN', 1 + outer)) return refuse(`${w} JOIN`);
    c.pos += 2 + outer;
    return w;
  }
  if (w === 'NATURAL' || w === 'EXCEPTION') return refuse(`${w} JOIN`);
  return undefined;
}

// Table, table dérivée ou jointure entre parenthèses, suivie de son nom de corrélation
function parseRef(c: Cursor, parseSelect: SelectParser, at: number): FromItem {
  const t = c.tokens[c.pos];
  if (isWord(c, 'LATERAL')) return refuse('LATERAL');
  if (isWord(c, 'TABLE') && isKind(c, 'lparen', 1)) return refuse('TABLE (fonction de table)');
  if (t?.kind === 'lparen') {
    c.pos++;
    if (isWord(c, 'WITH')) return refuse('WITH dans une table dérivée (WITH n\'est permis qu\'en tête du SELECT)');
    if (isWord(c, 'SELECT')) {
      const textStart = c.tokens[c.pos].start ?? 0;
      const select = setOperatorAhead(c) ? undefined : parseSelect(c);   // fullselect (UNION...) : analysé et exécuté par planSelect depuis le texte
      if (!select) c.pos = closingAt(c);
      const textEnd = c.tokens[c.pos]?.start ?? c.text.length;
      expectKind(c, 'rparen');
      const corr = correlation(c);
      if (!corr) return refuse('Table dérivée sans nom de corrélation (obligatoire dans Db2 for i)');
      const columns = isKind(c, 'lparen') ? columnList(c) : undefined;
      return { kind: 'derived', ...(select && { select }), alias: corr, ...(columns && { columns }), sql: c.text.slice(textStart, textEnd).trim() };
    }
    const inner = parseFrom(c, parseSelect);
    expectKind(c, 'rparen');
    if (correlation(c)) return refuse('Nom de corrélation sur une jointure entre parenthèses');
    if (inner.kind !== 'join') return inner;
    c.unsupported ??= `Clause FROM '${restText(c, at)}'`;   // jointure entre parenthèses : analysée, mais refusée à l'exécution
    return { ...inner, paren: true };
  }
  if (t?.kind !== 'word' || CLAUSE_WORDS.test(t.value)) return syntaxError(c, 'nom de table');
  c.pos++;
  let name = t.value;
  // schema/table : « / » (jeton opérateur) entre deux noms
  if (c.tokens[c.pos]?.kind === 'op' && (c.tokens[c.pos] as { value: string }).value === '/' && c.tokens[c.pos + 1]?.kind === 'word') {
    name += `/${(c.tokens[c.pos + 1] as { value: string }).value}`;
    c.pos += 2;
  }
  const alias = correlation(c);
  return { kind: 'table', name, ...(alias && { alias }) };
}

// Rang de la parenthèse fermante de la parenthèse ouverte juste avant le jeton courant (fin des jetons si elle manque)
function closingAt(c: Cursor): number {
  let depth = 0;
  for (let i = c.pos; i < c.tokens.length; i++) {
    if (c.tokens[i].kind === 'lparen') depth++;
    else if (c.tokens[i].kind === 'rparen' && depth-- === 0) return i;
  }
  return c.tokens.length;
}

// UNION / INTERSECT / EXCEPT à profondeur 0 avant la parenthèse fermante
function setOperatorAhead(c: Cursor): boolean {
  for (let i = c.pos, depth = 0; i < closingAt(c); i++) {
    const t = c.tokens[i];
    if (t.kind === 'lparen') depth++;
    else if (t.kind === 'rparen') depth--;
    else if (depth === 0 && t.kind === 'word' && /^(UNION|INTERSECT|EXCEPT)$/i.test(t.value)) return true;
  }
  return false;
}

// [AS] nom : jamais un mot de clause
function correlation(c: Cursor): string | undefined {
  if (isWord(c, 'AS')) { c.pos++; return takeName(c, 'nom de corrélation'); }
  const t = c.tokens[c.pos];
  return t?.kind === 'word' && !t.value.includes('.') && !CLAUSE_WORDS.test(t.value) ? takeName(c, 'nom de corrélation') : undefined;
}

function columnList(c: Cursor): string[] {
  expectKind(c, 'lparen');
  const names = [takeName(c, 'nom de colonne')];
  while (isKind(c, 'comma')) { c.pos++; names.push(takeName(c, 'nom de colonne')); }
  expectKind(c, 'rparen');
  return names;
}
