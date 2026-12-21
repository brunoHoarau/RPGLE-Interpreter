// SELECT avec GROUP BY, HAVING et agrégats : un groupe = une ligne de résultat (colonnes de groupe + agrégats).
// Règles DB2 for i : une colonne de la liste qui n'est pas dans GROUP BY est refusée (SQL0122), de même qu'un ORDER BY non groupé ;
// une colonne de HAVING hors GROUP BY et hors agrégat donne SQL0119 ; un HAVING sans GROUP BY forme un groupe unique ;
// les NULL forment un seul groupe ; GROUP BY sur ensemble vide : aucun groupe (SQLCOD 100) ; sans GROUP BY : toujours un groupe.
import type { TableDefinition } from '../context';
import { NotSupportedError } from '../errors';
import { aggregateRow, parseAggregate, replaceAggregates } from './aggregate';
import { evaluateExpression } from './evaluate';
import { parseExpression } from './expression';
import type { SqlExpr } from './expression';
import { checkHavingColumns, compileGroupExpression, notGrouped, parseGroupExpression, substituteGroupExprs } from './group-expression';
import type { GroupExpr } from './group-expression';
import type { Aggregate } from './aggregate';
import { sortRows } from './order';
import type { OrderKey } from './order';
import { mapOutsideSubqueries, splitTopLevel } from './text';
import type { HostVariables } from './types';
import { SqlError } from './types';
import { compileWhere } from './where';

// Le texte contient-il un agrégat (hors sous-requête) ?
export const hasAggregate = (text: string): boolean => {
  let found = false;
  mapOutsideSubqueries(text, chunk => replaceAggregates(chunk, agg => { found = true; return agg; }));
  return found;
};
const KEYWORDS = new Set(['AND', 'OR', 'NOT', 'IS', 'NULL']);

const valueOf = (row: any, column: string): any => {
  const key = column in row ? column : Object.keys(row).find(k => k.toUpperCase() === column);
  return key === undefined ? undefined : row[key];
};

export interface GroupQuery {
  table: TableDefinition;
  rows: any[];                       // lignes retenues par WHERE
  items: string[];                   // liste du SELECT (colonnes en majuscules, agrégats normalisés FN(ARG), clé de sortie d'une expression)
  rawItems: string[];                // texte écrit de chaque élément
  expressionItems: boolean[];        // expression (fonction, opérateur) et non colonne ou agrégat seul
  aggregates: (Aggregate | undefined)[];
  groupBy?: string;
  having?: string;
  orderBy?: string;
  known: Set<string>;                // colonnes connues de la table
  hostVars: HostVariables;
  tables: { [name: string]: TableDefinition };
}

// Colonnes de groupe : noms de colonnes, ou clés cachées GRPn des expressions (calculées par ligne avant le regroupement)
function parseGroupBy(text: string, known: Set<string>, typing: { table: TableDefinition; hostVars: HostVariables }): { columns: string[]; exprs: GroupExpr[] } {
  const exprs: GroupExpr[] = [];
  const columns = splitTopLevel(text, ',').map(part => {
    const column = part.trim().toUpperCase();
    if (!/^[A-Z_$#@][\w$#@]*$/.test(column)) {
      const g = parseGroupExpression(part.trim(), `GRP${exprs.length}`, known, hasAggregate(part), typing);
      exprs.push(g);
      return g.key;
    }
    if (known.size > 0 && !known.has(column)) throw new SqlError(`Colonne inconnue: ${column}`, -206, '42703');
    return column;
  });
  return { columns, exprs };
}

// Clé de regroupement : NULL = un groupe, les blancs de fin d'un texte sont ignorés
const groupKey = (row: any, columns: string[]): string =>
  JSON.stringify(columns.map(column => {
    const v = valueOf(row, column);
    return v === null || v === undefined ? null : typeof v === 'string' ? v.replace(/ +$/, '') : v;
  }));

// ORDER BY d'un groupe : colonne de groupe, agrégat ou numéro de colonne de la liste
function orderKeys(text: string, items: string[], groupColumns: string[], known: Set<string>, add: (a: Aggregate) => void, hidden: (term: string) => string): OrderKey[] {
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
    if (!/^[A-Z_$#@][\w$#@]*$/.test(column)) return { column: hidden(term), descending };
    if (known.size > 0 && !known.has(column)) throw new SqlError(`Colonne inconnue: ${column}`, -206, '42703');
    if (!groupColumns.includes(column)) throw notGrouped(`ORDER BY ${column}`);
    return { column, descending };
  });
}

export function groupRows(q: GroupQuery): any[] {
  const typing = { table: q.table, hostVars: q.hostVars };
  const { columns: groupColumns, exprs: groupExprs } = q.groupBy === undefined ? { columns: [], exprs: [] } : parseGroupBy(q.groupBy, q.known, typing);
  q.items.forEach((item, i) => {
    if (!q.aggregates[i] && !q.expressionItems[i] && (item === '*' || !groupColumns.includes(item))) throw notGrouped(`Liste du SELECT '${item}'`);
  });
  const specs = new Map<string, Aggregate>();
  const add = (a: Aggregate) => specs.set(a.text, a);
  q.aggregates.forEach(a => a && add(a));

  // Chaque agrégat d'un texte (HAVING, expression) devient une colonne AGGn d'une table de groupes
  const placeholders = new Map<string, string>();
  const rewrite = (text: string) => mapOutsideSubqueries(text, chunk => replaceAggregates(chunk, found => {
    const aggregate = parseAggregate(found)!;
    add(aggregate);
    if (!placeholders.has(aggregate.text)) placeholders.set(aggregate.text, `AGG${placeholders.size}`);
    return placeholders.get(aggregate.text)!;
  }));

  // Expressions de la liste (clé de sortie = items[i]) et du ORDER BY (clé cachée ORDERn, retirée après le tri)
  const computed: { key: string; expr: SqlExpr }[] = [];
  const hiddenKeys: string[] = [];
  q.expressionItems.forEach((isExpr, i) => {
    if (!isExpr) return;
    const text = /^(.*\S)\s+AS\s+[A-Za-z_][\w$#@]*$/is.exec(q.rawItems[i])?.[1] ?? q.rawItems[i];
    computed.push({ key: q.items[i], expr: compileGroupExpression(text, rewrite, q.known, groupColumns, groupExprs, typing) });
  });
  const hidden = (term: string) => {
    const key = `ORDER${hiddenKeys.length}`;
    hiddenKeys.push(key);
    computed.push({ key, expr: compileGroupExpression(term, rewrite, q.known, groupColumns, groupExprs, typing) });
    return key;
  };

  // HAVING : une colonne hors GROUP BY et hors agrégat donne SQL0119
  let having: string | undefined;
  if (q.having !== undefined) {
    having = rewrite(q.having);
    if (groupExprs.length > 0) checkHavingColumns(substituteGroupExprs(parseExpression(having, null), groupExprs), q.known, groupColumns);
    else {
      const outside: string[] = [];   // texte hors sous-requêtes : leurs colonnes sont celles de la sous-requête
      mapOutsideSubqueries(having, chunk => { outside.push(chunk); return chunk; });
      const outsideStrings = outside.join(' ').split(/('(?:[^']|'')*')/).filter((_, i) => i % 2 === 0).join(' ');
      for (const [word] of outsideStrings.matchAll(/:?\b[A-Za-z_$#@][\w$#@]*/g)) {
        const name = word.toUpperCase();
        if (word.startsWith(':') || KEYWORDS.has(name) || /^AGG\d+$/.test(name)) continue;
        if (q.known.has(name) && !groupColumns.includes(name)) throw new SqlError(`HAVING ${name} : colonne absente du GROUP BY`, -119, '42803');
      }
    }
  }
  const order = q.orderBy === undefined ? undefined : orderKeys(q.orderBy, q.items, groupColumns, q.known, add, hidden);

  return runGroups({ table: q.table, rows: q.rows, hostVars: q.hostVars, groupColumns, groupExprs, specs, placeholders, computed, hiddenKeys, order,
    having: having === undefined ? undefined : holder => compileWhere(having!, holder, q.hostVars, q.tables, undefined, groupExprs) });
}

// Ce que l'analyse d'un SELECT groupé (texte : groupRows ; arbre : group-tree.ts) remet à l'exécution
export interface GroupRun {
  table: TableDefinition;
  rows: any[];                                    // lignes retenues par WHERE
  hostVars: HostVariables;
  groupColumns: string[];                         // colonnes de groupe (noms de colonnes ou clés GRPn)
  groupExprs: GroupExpr[];
  specs: Map<string, Aggregate>;                  // agrégats à calculer, par texte normalisé
  placeholders: Map<string, string>;              // texte normalisé d'un agrégat -> colonne AGGn vue par les expressions et HAVING
  computed: { key: string; expr: SqlExpr }[];     // expressions de la liste et du ORDER BY, sur la ligne de groupe
  hiddenKeys: string[];                           // clés cachées (ORDERn) retirées après le tri
  order?: OrderKey[];
  having?: (holder: TableDefinition) => (row: any) => boolean;   // prédicat HAVING, compilé sur la ligne de groupe
}

export function runGroups(g: GroupRun): any[] {
  const { groupColumns, groupExprs, specs, placeholders, computed, hiddenKeys, order } = g;
  const q = { table: g.table, rows: g.rows, hostVars: g.hostVars };
  // Groupes dans l'ordre de première apparition, puis résultat : colonnes de groupe et agrégats demandés
  const groups = new Map<string, any[]>();
  const rows = groupExprs.length === 0 ? q.rows : q.rows.map(row => ({ ...row, ...Object.fromEntries(groupExprs.map(g => [g.key, evaluateExpression(g.expr, row, q.hostVars)])) }));
  if (groupColumns.length === 0) groups.set('', rows);
  else for (const row of rows) {
    const key = groupKey(row, groupColumns);
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  const results = [...groups.values()].map(rows => {
    const result: { [column: string]: any } = {};
    for (const column of groupColumns) result[column] = valueOf(rows[0], column);
    for (const spec of specs.values()) Object.assign(result, aggregateRow(q.table, rows, [spec], q.hostVars));
    return result;
  });
  // Ligne de groupe vue par HAVING et par les expressions : colonnes de groupe et AGGn
  const holder: TableDefinition = { columns: [...groupColumns, ...placeholders.values()].map(name => ({ name, type: q.table.columns.find(c => c.name.toUpperCase() === name)?.type ?? 'AUTO' })), data: [] };
  holder.data = results.map(result => ({ ...result, ...Object.fromEntries([...placeholders].map(([text, name]) => [name, result[text]])) }));
  const outputs = results.map((result, i) => {
    const out = { ...result };
    for (const { key, expr } of computed) {
      const value = evaluateExpression(expr, holder.data[i], q.hostVars);
      if (typeof value === 'boolean') throw new NotSupportedError(`Prédicat dans la liste d'un SELECT '${key}'`);
      out[key] = value;
    }
    return out;
  });
  let kept = outputs;
  if (g.having) {
    const holds = g.having(holder);
    kept = outputs.filter((_, i) => holds(holder.data[i]));
  }
  // Sans ORDER BY, l'ordre des groupes n'est pas garanti par DB2 for i : ordre croissant des colonnes de groupe (écrivez ORDER BY)
  const sorted = sortRows(kept, order ?? groupColumns.map(column => ({ column, descending: false })));
  return hiddenKeys.length === 0 ? sorted : sorted.map(row => { const out = { ...row }; hiddenKeys.forEach(k => delete out[k]); return out; });
}
