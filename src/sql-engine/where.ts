// Clause WHERE : analyse par l'analyseur unique d'expressions, évaluation en logique ternaire (seul true retient la ligne).
import type { TableDefinition } from '../context';
import { NotSupportedError } from '../errors';
import { evaluateExpression } from './evaluate';
import { childrenOf, parseExpression } from './expression';
import type { SqlExpr } from './expression';
import { substituteGroupExprs } from './group-expression';
import type { GroupExpr } from './group-expression';
import { columnNames, getHostVariable } from './support';
import { annotateLengths } from './length';
import { resolveSubqueries } from './subquery';
import type { HostVariables } from './types';

// Analyse la clause une seule fois et renvoie un prédicat par ligne.
// Toute construction non reconnue lève une erreur : une condition mal comprise
// ne doit jamais sélectionner (et donc modifier ou supprimer) toutes les lignes.
// `tables` : tables accessibles aux sous-requêtes ; sans lui, une sous-requête est refusée.
export function compileWhere(clause: string, table: TableDefinition, hostVars: HostVariables, tables?: { [name: string]: TableDefinition }, exposed?: string, groupExprs: GroupExpr[] = []): (row: any) => boolean {
  const known = columnNames(table);
  return compileWhereExpr(substituteGroupExprs(parseExpression(clause, known), groupExprs), clause, table, hostVars, tables, exposed);
}

// Même contrôle et même évaluation pour une condition déjà analysée (clause : son texte, pour les messages)
export function compileWhereExpr(expr: SqlExpr, clause: string, table: TableDefinition, hostVars: HostVariables, tables?: { [name: string]: TableDefinition }, exposed?: string, resolver?: (expr: SqlExpr) => void): (row: any) => boolean {
  const known = columnNames(table);
  const check = (e: SqlExpr): void => {
    if (e.kind === 'column' && !known.has(e.name)) throw new Error(`Colonne inconnue: ${e.name}`);
    if (e.kind === 'host') getHostVariable(e.name, hostVars);   // variable hôte non déclarée : erreur dès la compilation
    childrenOf(e).forEach(check);
  };
  check(expr);
  annotateLengths(expr, table, hostVars);
  if (resolver) resolver(expr);   // chemin de l'arbre (select-subquery.ts)
  else resolveSubqueries(expr, tables, hostVars, exposed === undefined ? undefined : { exposed, columns: known });
  return (row: any) => {
    const value = evaluateExpression(expr, row, hostVars);
    if (value !== null && typeof value !== 'boolean') throw new NotSupportedError(`Clause WHERE non booléenne : ${clause}`);
    return value === true;
  };
}
