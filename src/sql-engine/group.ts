// Exécution d'un SELECT groupé (GROUP BY, HAVING, agrégats) : un groupe = une ligne de résultat (colonnes de groupe + agrégats).
// Règles DB2 for i : les NULL forment un seul groupe ; GROUP BY sur ensemble vide : aucun groupe (SQLCOD 100) ; sans GROUP BY : toujours un groupe.
// L'analyse (SQL0122, SQL0119, agrégats) est faite par group-tree.ts, qui remet ici un GroupRun.
import type { TableDefinition } from '../context';
import { NotSupportedError } from '../errors';
import { aggregateRow } from './aggregate';
import { evaluateExpression } from './evaluate';
import type { SqlExpr } from './expression';
import type { GroupExpr } from './group-expression';
import type { Aggregate } from './aggregate';
import { sortRows } from './order';
import type { OrderKey } from './order';
import type { HostVariables } from './types';

const valueOf = (row: any, column: string): any => {
  const key = column in row ? column : Object.keys(row).find(k => k.toUpperCase() === column);
  return key === undefined ? undefined : row[key];
};

// Clé de regroupement : NULL = un groupe, les blancs de fin d'un texte sont ignorés
const groupKey = (row: any, columns: string[]): string =>
  JSON.stringify(columns.map(column => {
    const v = valueOf(row, column);
    return v === null || v === undefined ? null : typeof v === 'string' ? v.replace(/ +$/, '') : v;
  }));

// Ce que l'analyse d'un SELECT groupé (group-tree.ts) remet à l'exécution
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
