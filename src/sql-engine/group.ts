// SELECT avec GROUP BY, HAVING et agrégats : un groupe = une ligne de résultat (colonnes de groupe + agrégats).
// Règles DB2 for i : une colonne de la liste qui n'est pas dans GROUP BY est refusée (SQL0122), de même qu'un ORDER BY non groupé ;
// une colonne de HAVING hors GROUP BY et hors agrégat donne SQL0119 ; un HAVING sans GROUP BY forme un groupe unique ;
// les NULL forment un seul groupe ; GROUP BY sur ensemble vide : aucun groupe (SQLCOD 100) ; sans GROUP BY : toujours un groupe.
import type { TableDefinition } from '../context';
import { NotSupportedError } from '../errors';
import { aggregateRow, parseAggregate } from './aggregate';
import type { Aggregate } from './aggregate';
import { sortRows } from './order';
import type { OrderKey } from './order';
import { mapOutsideSubqueries, splitTopLevel } from './text';
import type { HostVariables } from './types';
import { SqlError } from './types';
import { compileWhere } from './where';

const AGGREGATE_IN_TEXT = /\b(COUNT|SUM|AVG|MIN|MAX)\s*\(\s*(\*|\w+)\s*\)/gi;
const KEYWORDS = new Set(['AND', 'OR', 'NOT', 'IS', 'NULL']);
const notGrouped = (what: string) => new SqlError(`${what} : colonne ou expression non valide, absente du GROUP BY`, -122, '42803');

const valueOf = (row: any, column: string): any => {
  const key = column in row ? column : Object.keys(row).find(k => k.toUpperCase() === column);
  return key === undefined ? undefined : row[key];
};

export interface GroupQuery {
  table: TableDefinition;
  rows: any[];                       // lignes retenues par WHERE
  items: string[];                   // liste du SELECT (colonnes en majuscules, agrégats normalisés FN(ARG))
  aggregates: (Aggregate | undefined)[];
  groupBy?: string;
  having?: string;
  orderBy?: string;
  known: Set<string>;                // colonnes connues de la table
  hostVars: HostVariables;
  tables: { [name: string]: TableDefinition };
}

function parseGroupBy(text: string, known: Set<string>): string[] {
  return splitTopLevel(text, ',').map(part => {
    const column = part.trim().toUpperCase();
    if (!/^[A-Z_$#@][\w$#@]*$/.test(column)) throw new NotSupportedError(`GROUP BY '${part.trim()}' (seuls des noms de colonnes sont permis)`);
    if (known.size > 0 && !known.has(column)) throw new SqlError(`Colonne inconnue: ${column}`, -206, '42703');
    return column;
  });
}

// Clé de regroupement : NULL = un groupe, les blancs de fin d'un texte sont ignorés
const groupKey = (row: any, columns: string[]): string =>
  JSON.stringify(columns.map(column => {
    const v = valueOf(row, column);
    return v === null || v === undefined ? null : typeof v === 'string' ? v.replace(/ +$/, '') : v;
  }));

// ORDER BY d'un groupe : colonne de groupe, agrégat ou numéro de colonne de la liste
function orderKeys(text: string, items: string[], groupColumns: string[], known: Set<string>, add: (a: Aggregate) => void): OrderKey[] {
  return splitTopLevel(text, ',').map(part => {
    const m = /^(.*?)(?:\s+(ASC|DESC))?$/i.exec(part.trim())!;
    const descending = m[2]?.toUpperCase() === 'DESC';
    const term = m[1].trim();
    if (/^\d+$/.test(term)) {
      const column = items[Number(term) - 1];
      if (column === undefined) throw new SqlError(`ORDER BY ${term} : numéro de colonne hors de la liste du SELECT`, -125, '42805');
      return { column, descending };
    }
    const aggregate = parseAggregate(term);
    if (aggregate) { add(aggregate); return { column: aggregate.text, descending }; }
    const column = term.toUpperCase();
    if (!/^[A-Z_$#@][\w$#@]*$/.test(column)) throw new NotSupportedError(`ORDER BY '${term}' (seuls des noms de colonnes, agrégats ou numéros sont permis)`);
    if (known.size > 0 && !known.has(column)) throw new SqlError(`Colonne inconnue: ${column}`, -206, '42703');
    if (!groupColumns.includes(column)) throw notGrouped(`ORDER BY ${column}`);
    return { column, descending };
  });
}

export function groupRows(q: GroupQuery): any[] {
  const groupColumns = q.groupBy === undefined ? [] : parseGroupBy(q.groupBy, q.known);
  q.items.forEach((item, i) => {
    if (!q.aggregates[i] && (item === '*' || !groupColumns.includes(item))) throw notGrouped(`Liste du SELECT '${item}'`);
  });
  const specs = new Map<string, Aggregate>();
  const add = (a: Aggregate) => specs.set(a.text, a);
  q.aggregates.forEach(a => a && add(a));

  // HAVING : chaque agrégat devient une colonne AGGn d'une table de groupes ; une autre colonne doit être dans GROUP BY (SQL0119)
  const placeholders = new Map<string, string>();
  let having: string | undefined;
  if (q.having !== undefined) {
    having = mapOutsideSubqueries(q.having, chunk => chunk.replace(AGGREGATE_IN_TEXT, found => {
      const aggregate = parseAggregate(found)!;
      add(aggregate);
      if (!placeholders.has(aggregate.text)) placeholders.set(aggregate.text, `AGG${placeholders.size}`);
      return placeholders.get(aggregate.text)!;
    }));
    const outside: string[] = [];   // texte hors sous-requêtes : leurs colonnes sont celles de la sous-requête
    mapOutsideSubqueries(having, chunk => { outside.push(chunk); return chunk; });
    const outsideStrings = outside.join(' ').split(/('(?:[^']|'')*')/).filter((_, i) => i % 2 === 0).join(' ');
    for (const [word] of outsideStrings.matchAll(/:?\b[A-Za-z_$#@][\w$#@]*/g)) {
      const name = word.toUpperCase();
      if (word.startsWith(':') || KEYWORDS.has(name) || /^AGG\d+$/.test(name)) continue;
      if (q.known.has(name) && !groupColumns.includes(name)) throw new SqlError(`HAVING ${name} : colonne absente du GROUP BY`, -119, '42803');
    }
  }
  const order = q.orderBy === undefined ? undefined : orderKeys(q.orderBy, q.items, groupColumns, q.known, add);

  // Groupes dans l'ordre de première apparition, puis résultat : colonnes de groupe et agrégats demandés
  const groups = new Map<string, any[]>();
  if (groupColumns.length === 0) groups.set('', q.rows);
  else for (const row of q.rows) {
    const key = groupKey(row, groupColumns);
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  const results = [...groups.values()].map(rows => {
    const result: { [column: string]: any } = {};
    for (const column of groupColumns) result[column] = valueOf(rows[0], column);
    for (const spec of specs.values()) Object.assign(result, aggregateRow(q.table, rows, [spec]));
    return result;
  });
  let kept = results;
  if (having !== undefined) {
    const holder: TableDefinition = { columns: [...groupColumns, ...placeholders.values()].map(name => ({ name, type: 'AUTO' })), data: [] };
    const asRow = (result: any) => ({ ...result, ...Object.fromEntries([...placeholders].map(([text, name]) => [name, result[text]])) });
    holder.data = results.map(asRow);
    const holds = compileWhere(having, holder, q.hostVars, q.tables);
    kept = results.filter((_, i) => holds(holder.data[i]));
  }
  // Sans ORDER BY, l'ordre des groupes n'est pas garanti par DB2 for i : ordre croissant des colonnes de groupe (écrivez ORDER BY)
  return sortRows(kept, order ?? groupColumns.map(column => ({ column, descending: false })));
}
