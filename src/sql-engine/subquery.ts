// Sous-requêtes d'une expression : repérage du nœud et forme des valeurs rendues (l'exécution est dans select-subquery.ts).
import { selectedColumns } from './select';
import type { SelectPlan } from './select';
import type { SqlExpr } from './expression';
import { SqlError } from './types';

export const subqueryOf = (expr: SqlExpr) =>
  expr.kind === 'subquery' || expr.kind === 'exists' || expr.kind === 'quantified' || expr.kind === 'in' || expr.kind === 'rowIn' ? expr.sub : undefined;

// Valeurs d'une sous-requête : une par ligne pour EXISTS, la première colonne pour les autres, width colonnes pour une comparaison de lignes
export function shapeValues(plan: SelectPlan, anyColumns: boolean, scalar: boolean, width: number): any[] {
  const columns = selectedColumns(plan);
  if (anyColumns) return plan.rows.map(() => 1);
  if (width > 0) {
    if (columns.length !== width) throw new SqlError('Le nombre de colonnes de la sous-requête diffère de celui de la ligne comparée', -104, '42601');
    return plan.rows.map(row => columns.map(key => {
      const actual = Object.keys(row).find(k => k.toUpperCase() === key.toUpperCase());
      const v = actual === undefined ? null : row[actual];
      return v === undefined ? null : v;
    }));
  }
  if (columns.length !== 1) throw new SqlError('La sous-requête doit renvoyer une seule colonne', -412, '42823');
  const key = columns[0];
  const values = plan.rows.map(row => {
    const actual = Object.keys(row).find(k => k.toUpperCase() === key.toUpperCase());
    const v = actual === undefined ? null : row[actual];
    return v === undefined ? null : v;
  });
  if (scalar && values.length > 1) throw new SqlError('La sous-requête scalaire renvoie plusieurs lignes', -811, '21000');
  return values;
}
