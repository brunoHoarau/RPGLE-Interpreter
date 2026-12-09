// LENGTH d'un CHAR(n) : n, blancs de bourrage compris. L'évaluateur ne voit que des valeurs ; la longueur déclarée
// (colonne de la table, variable hôte) est donc posée sur l'appel avant l'évaluation (CallExpr.fixedLength).
import type { TableDefinition } from '../context';
import { parseFieldType } from '../files';
import { childrenOf } from './expression';
import type { SqlExpr } from './expression';
import type { HostVariables } from './types';

export function annotateLengths(expr: SqlExpr, table: TableDefinition | undefined, hostVars: HostVariables): void {
  if (expr.kind === 'call' && expr.name === 'LENGTH' && expr.args.length === 1) {
    const arg = expr.args[0];
    const type = arg.kind === 'column'
      ? parseFieldType(table?.columns.find(c => c.name.toUpperCase() === arg.name)?.type ?? '')
      : arg.kind === 'host' ? hostVars.type?.(arg.name) : undefined;
    if (type?.typeName === 'char' && type.length !== undefined) expr.fixedLength = type.length;
  }
  childrenOf(expr).forEach(child => annotateLengths(child, table, hostVars));
}
