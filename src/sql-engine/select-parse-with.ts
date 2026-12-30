// En-tête WITH d'un SELECT : expressions de table communes. Chaque CTE est lue comme du texte (fullselect entre parenthèses) ; elles sont analysées
// et exécutées par select-with.ts. WITH RECURSIVE, DETERMINISTIC, SEARCH et CYCLE sont refusés.
import type { WithQuery } from './select-ast';
import { tokenize } from './expression-tokens';
import { Cursor, expectKind, isKind, isWord, refuse, restText, syntaxError, takeName } from './select-parse-cursor';

// null si le texte ne commence pas par WITH
export function parseWith(sql: string): WithQuery | null {
  const text = sql.trim().replace(/;\s*$/, '');
  const c: Cursor = { tokens: tokenize(text), text, pos: 0 };
  if (!isWord(c, 'WITH')) return null;
  c.pos++;
  if (isWord(c, 'RECURSIVE')) refuse('WITH RECURSIVE (expression de table récursive)');
  const ctes: WithQuery['ctes'] = [];
  for (;;) {
    const name = takeName(c, 'nom de la table commune');
    let columns: string[] | undefined;
    if (isKind(c, 'lparen')) {
      c.pos++;
      columns = [takeName(c, 'nom de colonne')];
      while (isKind(c, 'comma')) { c.pos++; columns.push(takeName(c, 'nom de colonne')); }
      expectKind(c, 'rparen');
    }
    if (isWord(c, 'NOT') || isWord(c, 'DETERMINISTIC')) refuse(`${isWord(c, 'NOT') ? 'NOT ' : ''}DETERMINISTIC (table commune)`);
    if (!isWord(c, 'AS')) syntaxError(c, 'AS');
    c.pos++;
    if (!isKind(c, 'lparen')) syntaxError(c, "'('");
    const open = c.pos;
    let depth = 0;
    let close = -1;
    for (let i = open; i < c.tokens.length && close < 0; i++) {
      if (c.tokens[i].kind === 'lparen') depth++;
      else if (c.tokens[i].kind === 'rparen' && --depth === 0) close = i;
    }
    if (close < 0) syntaxError(c, "')'");
    ctes.push({ name, ...(columns && { columns }), sql: text.slice(c.tokens[open + 1].start, c.tokens[close].start).trim() });
    c.pos = close + 1;
    if (isWord(c, 'SEARCH')) refuse('SEARCH (table commune récursive)');
    if (isWord(c, 'CYCLE')) refuse('CYCLE (table commune récursive)');
    if (!isKind(c, 'comma')) break;
    c.pos++;
  }
  if (c.pos >= c.tokens.length) syntaxError(c, 'SELECT');
  return { ctes, body: restText(c) };
}
