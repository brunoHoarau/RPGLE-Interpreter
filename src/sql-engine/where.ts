// Clause WHERE (et condition de jointure, HAVING) : évaluation en logique ternaire (seul true retient la ligne).
import type { TableDefinition } from '../context';
import { NotSupportedError } from '../errors';
import { evaluateExpression } from './evaluate';
import { childrenOf } from './expression';
import type { SqlExpr } from './expression';
import { columnNames, getHostVariable } from './support';
import { annotateLengths } from './length';
import { subqueryOf } from './subquery';
import type { HostVariables } from './types';

// Condition sans résolveur (ON d'une jointure) : une sous-requête y est refusée
function refuseSubqueries(e: SqlExpr): void {
  if (subqueryOf(e)) throw new NotSupportedError('Sous-requête à cet endroit');
  childrenOf(e).forEach(refuseSubqueries);
}

// Prédicat par ligne d'une condition déjà analysée (clause : son texte, pour les messages). Toute construction non reconnue lève une erreur :
// une condition mal comprise ne doit jamais sélectionner (et donc modifier ou supprimer) toutes les lignes.
export function compileWhereExpr(expr: SqlExpr, clause: string, table: TableDefinition, hostVars: HostVariables, resolver?: (expr: SqlExpr) => void): (row: any) => boolean {
  const known = columnNames(table);
  const check = (e: SqlExpr): void => {
    if (e.kind === 'column' && !known.has(e.name)) throw new Error(`Colonne inconnue: ${e.name}`);
    if (e.kind === 'host') getHostVariable(e.name, hostVars);   // variable hôte non déclarée : erreur dès la compilation
    childrenOf(e).forEach(check);
  };
  check(expr);
  annotateLengths(expr, table, hostVars);
  if (resolver) resolver(expr);   // sous-requêtes résolues depuis l'arbre (select-subquery.ts)
  else refuseSubqueries(expr);
  return (row: any) => {
    const value = evaluateExpression(expr, row, hostVars);
    if (value !== null && typeof value !== 'boolean') throw new NotSupportedError(`Clause WHERE non booléenne : ${clause}`);
    return value === true;
  };
}
