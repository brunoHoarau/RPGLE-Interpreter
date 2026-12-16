// LENGTH d'un CHAR(n) : n, blancs de bourrage compris. L'évaluateur ne voit que des valeurs ; la longueur déclarée
// (colonne de la table, variable hôte) est donc posée sur l'appel avant l'évaluation (CallExpr.fixedLength).
import type { TableDefinition } from '../context';
import { parseFieldType } from '../files';
import { childrenOf } from './expression';
import type { SqlExpr } from './expression';
import type { HostVariables } from './types';
import { isCodableNumeric } from '../num-codec';
import { declaredType } from './expr-type';

export function annotateLengths(expr: SqlExpr, table: TableDefinition | undefined, hostVars: HostVariables): void {
  // HEX(:variable) : type RPG de la variable hôte, dont dépendent les octets (seuls les types numériques codés sont supportés)
  if (expr.kind === 'call' && expr.name === 'HEX' && expr.args.length === 1 && expr.args[0].kind === 'host') {
    const type = hostVars.type?.(expr.args[0].name);
    if (isCodableNumeric(type)) expr.hexType = type;
  }
  if (expr.kind === 'call' && expr.name === 'LENGTH' && expr.args.length === 1) {
    const arg = expr.args[0];
    const type = arg.kind === 'column'
      ? parseFieldType(table?.columns.find(c => c.name.toUpperCase() === arg.name)?.type ?? '')
      : arg.kind === 'host' ? hostVars.type?.(arg.name) : undefined;
    if (type?.typeName === 'char' && type.length !== undefined) expr.fixedLength = type.length;
  }
  // Type SQL des feuilles (colonne de la table, variable hôte) : règles de l'arithmétique entière (expr-type.ts)
  if (expr.kind === 'column') expr.sqlType = declaredType(parseFieldType(table?.columns.find(c => c.name.toUpperCase() === expr.name)?.type ?? ''));
  else if (expr.kind === 'host') expr.sqlType = declaredType(hostVars.type?.(expr.name));
  childrenOf(expr).forEach(child => annotateLengths(child, table, hostVars));
}
