// Sous-requêtes non corrélées : exécutées une seule fois, avant le balayage des lignes de la requête externe.
// Une sous-requête qui référence une colonne de la requête externe (corrélée) est refusée.
import type { TableDefinition } from '../context';
import { NotSupportedError } from '../errors';
import { childrenOf } from './expression';
import type { SqlExpr } from './expression';
import { planSelect, selectedColumns } from './select';
import { SqlError } from './types';
import type { HostVariables } from './types';

type Tables = { [name: string]: TableDefinition };

// Remplit `values` de chaque sous-requête de l'arbre (EXISTS : une valeur par ligne ; autres : première et seule colonne)
export function resolveSubqueries(expr: SqlExpr, tables: Tables | undefined, hostVars: HostVariables): void {
  const sub = expr.kind === 'subquery' || expr.kind === 'exists' || expr.kind === 'quantified' || expr.kind === 'in' ? expr.sub : undefined;
  if (sub) {
    if (!tables) throw new NotSupportedError('Sous-requête à cet endroit');
    sub.values = run(sub.sql, tables, hostVars, expr.kind === 'exists', expr.kind === 'subquery');
  }
  childrenOf(expr).forEach(child => resolveSubqueries(child, tables, hostVars));
}

function run(sql: string, tables: Tables, hostVars: HostVariables, anyColumns: boolean, scalar: boolean): any[] {
  let plan;
  try {
    plan = planSelect(tables, sql, hostVars);
  } catch (error) {
    if (error instanceof Error && /^Colonne inconnue/.test(error.message)) {
      throw new NotSupportedError(`Sous-requête corrélée (colonne de la requête externe) ou colonne inconnue : ${error.message.replace(/^Colonne inconnue:\s*/, '')}`);
    }
    throw error;
  }
  const columns = selectedColumns(plan);
  if (anyColumns) return plan.rows.map(() => 1);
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
