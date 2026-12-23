// Conditions et valeurs de INSERT, UPDATE et DELETE (et HAVING) : leurs sous-requêtes sont résolues depuis l'arbre (select-subquery.ts), avec pour portée externe
// la table modifiée (SimpleScope). Une sous-requête que l'arbre ne couvre pas est exécutée sans corrélation : une référence externe y est une erreur.
import type { TableDefinition } from '../context';
import { parseExpression } from './expression';
import type { SqlExpr } from './expression';
import { SimpleScope } from './select-outer';
import { treeResolver } from './select-subquery';
import { resolveUncorrelated } from './subquery';
import { columnNames } from './support';
import type { HostVariables } from './types';
import { compileWhereExpr } from './where';

type Tables = { [name: string]: TableDefinition };

// Résolveur des sous-requêtes d'une expression évaluée sur les lignes de `table` (colonnes visibles sous le nom `exposed`) ; table absente : aucune colonne externe
export function dmlResolver(tables: Tables, hostVars: HostVariables, exposed: string, table?: TableDefinition): (expr: SqlExpr) => void {
  const scope = new SimpleScope(exposed.toUpperCase(), table ? columnNames(table) : new Set());
  return treeResolver(tables, hostVars, scope, e => resolveUncorrelated(e, tables, hostVars));
}

// Prédicat d'une clause WHERE de UPDATE / DELETE. Toute construction non reconnue lève une erreur : une condition mal comprise ne doit jamais
// sélectionner (et donc modifier ou supprimer) toutes les lignes.
export function compileDmlWhere(clause: string, table: TableDefinition, hostVars: HostVariables, tables: Tables, exposed: string): (row: any) => boolean {
  const expr = parseExpression(clause, columnNames(table));
  return compileWhereExpr(expr, clause, table, hostVars, tables, exposed, dmlResolver(tables, hostVars, exposed, table));
}
