// Exécution d'un SELECT précédé de WITH : chaque expression de table commune (CTE) est évaluée une fois, dans l'ordre, et matérialisée dans une copie du
// contexte `tables` sous son nom (elle masque la table de même nom, comme une table dérivée), visible des CTE suivantes et de tout le fullselect.
import type { TableDefinition } from '../context';
import { NotSupportedError } from '../errors';
import { childrenOf } from './expression';
import type { SqlExpr } from './expression';
import type { Query, SelectStmt, FromItem, WithQuery } from './select-ast';
import type { OuterBinding } from './select-outer';
import { parseWith } from './select-parse-with';
import { resultTable } from './select-derived';
import { exprsOf } from './select-run';
import { planStatement, queryOf } from './select-query';
import { parseSelect } from './select-parse';
import { AnyColumn } from './select-run';
import type { SelectPlan } from './select';
import { subqueryOf } from './subquery';
import type { HostVariables } from './types';
import { SqlError } from './types';

const cache = new Map<string, WithQuery | null>();

// En-tête WITH du texte ; null si le texte n'en a pas
export function withOf(sql: string): WithQuery | null {
  if (!/^\s*WITH\b/i.test(sql)) return null;
  let parsed = cache.get(sql);
  if (parsed === undefined) {
    if (cache.size >= 500) cache.clear();
    cache.set(sql, parsed = parseWith(sql));
  }
  return parsed;
}

export function planWith(tables: { [name: string]: TableDefinition }, query: WithQuery, hostVars: HostVariables, distinct: boolean, outer?: OuterBinding): SelectPlan {
  const names = query.ctes.map(cte => cte.name);
  const scope = { ...tables };
  query.ctes.forEach((cte, rank) => {
    if (names.indexOf(cte.name) !== rank) {
      // Hypothèse : SQLCOD -601 / 42710 (nom déjà utilisé) ; la référence locale ne donne pas le message
      throw new SqlError(`Nom de table commune '${cte.name}' en double dans le WITH`, -601, '42710');
    }
    if (cte.columns && new Set(cte.columns).size !== cte.columns.length) {
      // Hypothèse : SQLCOD -153 / 42734 (nom de colonne en double dans la liste de la table commune)
      throw new SqlError(`Noms de colonnes en double dans la liste de la table commune '${cte.name}'`, -153, '42734');
    }
    const refs = tablesReferenced(cte.sql);
    if (refs.has(cte.name)) throw new NotSupportedError(`Table commune '${cte.name}' auto-référente (expression récursive)`);
    const later = names.slice(rank + 1).find(name => refs.has(name));
    if (later) throw new NotSupportedError(`Table commune '${cte.name}' qui référence la table commune suivante '${later}' (référence cyclique ou à une CTE définie plus loin)`);
    const plan = planStatement(scope, cte.sql, hostVars, false);
    if (plan.hasInto) throw new NotSupportedError(`INTO dans la table commune '${cte.name}'`);
    scope[cte.name] = resultTable(plan, cte.columns, `de la table commune '${cte.name}'`);
  });
  return planStatement(scope, query.body, hostVars, distinct, outer);
}

// Noms de tables sans qualificatif lus par le texte (FROM, jointures, tables dérivées, sous-requêtes), en majuscules
function tablesReferenced(sql: string): Set<string> {
  const found = new Set<string>();
  const query: Query | null = queryOf(sql);
  const statements: SelectStmt[] = query ? leaves(query) : [parseSelect(sql, new AnyColumn())];
  const fromItem = (from: FromItem): void => {
    if (from.kind === 'table') { if (!/[./]/.test(from.name)) found.add(from.name.toUpperCase()); }
    else if (from.kind === 'derived') tablesReferenced(from.sql).forEach(n => found.add(n));
    else { fromItem(from.left); fromItem(from.right); }
  };
  const expression = (expr: SqlExpr): void => {
    const sub = subqueryOf(expr);
    if (sub) tablesReferenced(sub.sql).forEach(n => found.add(n));
    childrenOf(expr).forEach(expression);
  };
  for (const stmt of statements) {
    fromItem(stmt.from);
    exprsOf(stmt).forEach(expression);
    if (stmt.from.kind === 'join') exprsOfJoin(stmt.from).forEach(expression);
  }
  return found;
}

const leaves = (q: Query): SelectStmt[] => q.kind === 'select' ? [q.stmt] : [...leaves(q.left), ...leaves(q.right)];
const exprsOfJoin = (from: FromItem): SqlExpr[] => from.kind === 'join' ? [...(from.on ? [from.on] : []), ...exprsOfJoin(from.left), ...exprsOfJoin(from.right)] : [];
