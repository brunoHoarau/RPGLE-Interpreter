// Expressions de valeur (VALUES, SET) compilées en fonctions.
import { isDateTime } from '../datetime';
import { NotSupportedError } from '../errors';
import { evaluateExpression } from './evaluate';
import { childrenOf, parseExpression } from './expression';
import type { SqlExpr } from './expression';
import type { HostVariables } from './types';
import type { TableDefinition } from '../context';
import { annotateLengths } from './length';

// Analyse une expression de valeur et renvoie une fonction (ligne, variables hôtes) => valeur.
// `columns` : colonnes utilisables (SET) ; null pour VALUES, où aucune colonne n'est visible.
// `resolver` : résolution des sous-requêtes (modify-where.ts) ; sans lui, une sous-requête arrête le programme, comme toute construction hors périmètre.
export function compileValue(text: string, columns: Set<string> | null, table?: TableDefinition, hostVars?: HostVariables, resolver?: (expr: SqlExpr) => void): (row: any, hostVars: HostVariables) => any {
  const expr = parseExpression(text, columns);
  if (table && hostVars) annotateLengths(expr, table, hostVars);
  const check = (e: SqlExpr): void => {
    if (!resolver && (e.kind === 'subquery' || e.kind === 'exists' || e.kind === 'quantified' || ((e.kind === 'in' || e.kind === 'rowIn') && e.sub))) {
      throw new NotSupportedError(`Sous-requête dans une expression de valeur '${text.trim()}'`);
    }
    if (e.kind === 'column') {
      if (!columns) throw new NotSupportedError(`Expression SQL '${text.trim()}'`);
      if (!columns.has(e.name)) throw new Error(`Colonne inconnue: ${e.name}`);
    }
    childrenOf(e).forEach(check);
  };
  check(expr);
  if (resolver) resolver(expr);
  return (row, hostVars) => {
    const value = evaluateExpression(expr, row, hostVars);
    // Un prédicat (comparaison, LIKE...) n'est pas une valeur de colonne
    if (typeof value === 'boolean') throw new NotSupportedError(`Prédicat dans une expression de valeur '${text.trim()}'`);
    // Une colonne garde le texte *ISO d'une valeur date/heure (comme tables.json)
    return isDateTime(value) ? String(value) : value;
  };
}
