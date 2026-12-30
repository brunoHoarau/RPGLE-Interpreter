// SELECT / SELECT INTO : exécution (planSelect, partagé avec les curseurs), puis affectation INTO.
import type { TableDefinition } from '../context';
import { evaluateExpression } from './evaluate';
import { sortRows } from './order';
import type { OrderKey } from './order';
import { tableColumnNames, resultFor } from './support';
import { assignRow } from './into';
import type { IntoTarget } from './into';
import type { HostVariables, SQLResult } from './types';
import { SqlError } from './types';
import { annotateLengths } from './length';
import { checkExpression } from './select-scope';
import { planStatement } from './select-query';
import { planWith, withOf } from './select-with';

// Résultat de l'analyse d'un SELECT : lignes retenues (filtrées, triées, limitées) et liste demandée
export interface SelectPlan { table: TableDefinition; items: string[]; targets: IntoTarget[]; hasInto: boolean; rows: any[] }

// Colonnes d'une liste de SELECT : celles de la liste, ou toutes celles de la table pour *
export function selectedColumns(plan: SelectPlan): string[] {
  return plan.items[0] !== '*' ? plan.items : tableColumnNames(plan.table, plan.rows[0]);
}

// Trie, après avoir calculé les clés cachées des termes ORDER BY qui sont des expressions (retirées ensuite des lignes)
export function sortWithExpressions(rows: any[], keys: OrderKey[], known: Set<string>, hostVars: HostVariables, table: TableDefinition): any[] {
  const computed = keys.filter(k => k.expr);
  if (computed.length === 0) return sortRows(rows, keys);
  for (const { expr } of computed) { checkExpression(expr!, known, hostVars); annotateLengths(expr!, table, hostVars); }
  const withKeys = rows.map(row => {
    const out = { ...row };
    for (const k of computed) out[k.column] = evaluateExpression(k.expr!, row, hostVars);
    return out;
  });
  return sortRows(withKeys, keys).map(row => {
    const out = { ...row };
    for (const k of computed) delete out[k.column];
    return out;
  });
}

// DISTINCT : une seule ligne par combinaison de valeurs sélectionnées (les NULL sont égaux entre eux), la première rencontrée
export function distinctRows(plan: SelectPlan): any[] {
  const seen = new Set<string>();
  const columns = selectedColumns(plan);
  return plan.rows.filter(row => {
    const key = JSON.stringify(columns.map(col => {
      const actual = Object.keys(row).find(k => k.toUpperCase() === col.toUpperCase());
      return actual === undefined ? null : row[actual];
    }));
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

// Plan d'un SELECT ou d'un fullselect (UNION, INTERSECT, EXCEPT : select-setop.ts) : exécuté depuis son arbre (select-tree.ts), table seule, jointure, table dérivée, groupes et sous-requêtes compris
export function planSelect(tables: { [name: string]: TableDefinition }, sql: string, hostVars: HostVariables, distinct = false): SelectPlan {
  const withQuery = withOf(sql);
  return withQuery ? planWith(tables, withQuery, hostVars, distinct) : planStatement(tables, sql, hostVars, distinct);
}

// === SELECT ===
export function executeSelect(tables: { [name: string]: TableDefinition }, sql: string, hostVars: HostVariables): SQLResult {
  const { items, targets, hasInto, rows } = planSelect(tables, sql, hostVars);
  if (hasInto && items[0] !== '*' && targets.length !== items.length) {
    throw new SqlError(`SELECT INTO : ${items.length} colonne(s) pour ${targets.length} variable(s) hôte(s)`, -313, '07001');
  }
  // 3. Gestion INTO : autant de variables que de colonnes (SQLCOD -313), une seule ligne (SQLCOD -811)
  if (hasInto && rows.length > 0) {
    const firstRow = rows[0];
    const selected = items[0] === '*' ? Object.keys(firstRow).map(k => k.toUpperCase()) : items;
    if (targets.length !== selected.length) {
      throw new SqlError(`SELECT INTO : ${selected.length} colonne(s) pour ${targets.length} variable(s) hôte(s)`, -313, '07001');
    }
    if (rows.length > 1) throw new SqlError('SELECT INTO : plusieurs lignes trouvées', -811, '21000');

    // Toutes les colonnes sont validées, puis les NULL repérés (SQLCOD -305 sans indicateur), avant d'affecter quoi que ce soit
    const values = selected.map(targetCol => {
      const actualCol = Object.keys(firstRow).find(k => k.toUpperCase() === targetCol);
      if (actualCol === undefined) throw new Error(`Colonne inconnue: ${targetCol}`);
      return firstRow[actualCol];
    });
    assignRow(targets, selected, values, hostVars);
  }

  return resultFor(rows, rows.length);
}
