// L'évaluateur ne voit que des valeurs ; le type déclaré des colonnes et des variables hôtes (CHAR(n), INTEGER…) est posé sur
// les feuilles avant l'évaluation (sqlType), d'où se déduit le type des expressions (expr-type.ts).
import type { TableDefinition } from '../context';
import { parseFieldType } from '../files';
import { childrenOf } from './expression';
import type { SqlExpr } from './expression';
import type { HostVariables } from './types';
import { isCodableNumeric } from '../num-codec';
import { isDateTimeType } from '../datetime';
import { declaredType } from './expr-type';

export function annotateLengths(expr: SqlExpr, table: TableDefinition | undefined, hostVars: HostVariables): void {
  // HEX(:variable) : type RPG de la variable hôte, dont dépendent les octets (seuls les types numériques codés sont supportés)
  if (expr.kind === 'call' && expr.name === 'HEX' && expr.args.length === 1 && expr.args[0].kind === 'host') {
    const type = hostVars.type?.(expr.args[0].name);
    if (isCodableNumeric(type)) expr.hexType = type;
  }
  // Type SQL des feuilles (colonne de la table, variable hôte) : règles de l'arithmétique entière (expr-type.ts)
  if (expr.kind === 'column') {
    const field = parseFieldType(table?.columns.find(c => c.name.toUpperCase() === expr.name)?.type ?? '');
    expr.sqlType = declaredType(field);
    expr.dateKind = field && isDateTimeType(field.typeName) ? field.typeName : undefined;
  }
  else if (expr.kind === 'host') expr.sqlType = declaredType(hostVars.type?.(expr.name));
  childrenOf(expr).forEach(child => annotateLengths(child, table, hostVars));
}
