// Expressions d'un SELECT groupé (liste, ORDER BY) : agrégats et colonnes de GROUP BY combinés par des opérateurs ou des fonctions.
// Chaque agrégat est remplacé par une colonne AGGn (voir group.ts) ; une autre colonne doit figurer dans GROUP BY (SQL0122).
import { NotSupportedError } from '../errors';
import { childrenOf, parseExpression } from './expression';
import type { SqlExpr } from './expression';
import { SqlError } from './types';
import type { HostVariables } from './types';
import type { TableDefinition } from '../context';
import { annotateLengths } from './length';

export const notGrouped = (what: string) => new SqlError(`${what} : colonne ou expression non valide, absente du GROUP BY`, -122, '42803');

export const hasSubquery = (e: SqlExpr): boolean =>
  e.kind === 'subquery' || e.kind === 'exists' || e.kind === 'quantified' || (e.kind === 'in' && e.sub !== undefined) || childrenOf(e).some(hasSubquery);

const hasHostVariable = (e: SqlExpr): boolean => e.kind === 'host' || childrenOf(e).some(hasHostVariable);

function check(e: SqlExpr, what: string, known: Set<string>, groupColumns: string[]): void {
  if (e.kind === 'column' && !/^(AGG|GRP)\d+$/.test(e.name)) {   // AGGn : agrégat ; GRPn : expression du GROUP BY
    if (known.size > 0 && !known.has(e.name)) throw new SqlError(`Colonne inconnue: ${e.name}`, -206, '42703');
    if (!groupColumns.includes(e.name)) throw notGrouped(what);
  }
  childrenOf(e).forEach(c => check(c, what, known, groupColumns));
}

// Expression du GROUP BY : évaluée ligne par ligne dans la colonne cachée `key` (GRPn) ; `canon` identifie l'expression écrite
export interface GroupExpr { key: string; expr: SqlExpr; canon: string; columns: string[] }

const columnsOf = (e: SqlExpr): string[] => e.kind === 'column' ? [e.name] : childrenOf(e).flatMap(columnsOf);

// Terme de GROUP BY qui n'est pas un nom de colonne : un agrégat y est interdit (-120), un numéro ou une sous-requête refusés
export function parseGroupExpression(text: string, key: string, known: Set<string>, hasAggregate: boolean, typing?: { table: TableDefinition; hostVars: HostVariables }): GroupExpr {
  if (hasAggregate) throw new SqlError(`GROUP BY '${text}' : un agrégat n'est pas permis dans GROUP BY`, -120, '42903');
  return groupExpressionOf(parseExpression(text, null), text, key, known, typing);
}

// Même contrôle sur une expression déjà analysée (text : son texte, pour les messages)
export function groupExpressionOf(expr: SqlExpr, text: string, key: string, known: Set<string>, typing?: { table: TableDefinition; hostVars: HostVariables }): GroupExpr {
  if (expr.kind === 'literal') throw new NotSupportedError(`GROUP BY '${text}' (seuls des noms de colonnes ou des expressions sont permis)`);
  if (hasSubquery(expr)) throw new NotSupportedError(`Sous-requête dans GROUP BY '${text}'`);
  if (hasHostVariable(expr)) throw new NotSupportedError(`Variable hôte dans GROUP BY '${text}' (interdite par Db2 for i)`);
  const columns = columnsOf(expr);
  const canon = JSON.stringify(expr);   // avant l'annotation des types : les autres textes (HAVING, liste) sont comparés non annotés
  if (typing) annotateLengths(expr, typing.table, typing.hostVars);
  for (const name of columns) if (known.size > 0 && !known.has(name)) throw new SqlError(`Colonne inconnue: ${name}`, -206, '42703');
  return { key, expr, canon, columns };
}

// Remplace dans l'arbre (sur place) chaque sous-expression égale à une expression du GROUP BY par sa colonne cachée
function substitute(v: any, byCanon: Map<string, string>): any {
  if (Array.isArray(v)) return v.map(x => substitute(x, byCanon));
  if (v === null || typeof v !== 'object') return v;
  if ('kind' in v && byCanon.has(JSON.stringify(v))) return { kind: 'column', name: byCanon.get(JSON.stringify(v)) };
  for (const k of Object.keys(v)) v[k] = substitute(v[k], byCanon);
  return v;
}

export const substituteGroupExprs = (e: SqlExpr, groupExprs: GroupExpr[]): SqlExpr => substitute(e, new Map(groupExprs.map(g => [g.canon, g.key])));

// HAVING : une colonne hors agrégat et hors expression du GROUP BY donne SQL0119
export function checkHavingColumns(e: SqlExpr, known: Set<string>, groupColumns: string[]): void {
  if (e.kind === 'column' && !/^(AGG|GRP)\d+$/.test(e.name) && known.has(e.name) && !groupColumns.includes(e.name)) {
    throw new SqlError(`HAVING ${e.name} : colonne absente du GROUP BY`, -119, '42803');
  }
  childrenOf(e).forEach(c => checkHavingColumns(c, known, groupColumns));
}

// `rewrite` remplace les agrégats du texte par leurs colonnes AGGn
export function compileGroupExpression(text: string, rewrite: (t: string) => string, known: Set<string>, groupColumns: string[], groupExprs: GroupExpr[] = [], typing?: { table: TableDefinition; hostVars: HostVariables }): SqlExpr {
  return checkGroupExpression(parseExpression(rewrite(text), null), text, known, groupColumns, groupExprs, typing);
}

// Expression déjà analysée, agrégats déjà remplacés par leurs colonnes AGGn : expressions du GROUP BY substituées, types posés, colonnes contrôlées
export function checkGroupExpression(parsed: SqlExpr, text: string, known: Set<string>, groupColumns: string[], groupExprs: GroupExpr[] = [], typing?: { table: TableDefinition; hostVars: HostVariables }): SqlExpr {
  const expr: SqlExpr = substituteGroupExprs(parsed, groupExprs);
  if (typing) annotateLengths(expr, typing.table, typing.hostVars);
  if (hasSubquery(expr)) throw new NotSupportedError(`Sous-requête dans une expression avec agrégat ou GROUP BY '${text}'`);
  check(expr, `Expression '${text}'`, known, groupColumns);
  return expr;
}
