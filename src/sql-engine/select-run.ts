// Exécution d'un SELECT sur une seule source (table, ou table dérivée déjà matérialisée par select-derived.ts), groupé ou non, à partir de l'arbre de select-parse.ts.
// Le résultat a la forme de l'ancien chemin (SelectPlan : lignes de la table complétées des colonnes calculées) ; ce qui n'est pas
// couvert renvoie undefined et l'appelant retombe sur le chemin texte, qui décide alors du résultat ou du refus.
import type { TableDefinition } from '../context';
import { isDataStructure } from '../datatypes';
import { NotSupportedError } from '../errors';
import { evaluateExpression } from './evaluate';
import type { SqlExpr } from './expression';
import { annotateLengths } from './length';
import { stripQualifier } from './join';
import type { FromTable } from './join';
import type { SelectItem, SelectStmt } from './select-ast';
import { hasAggregate, hasScalarMinMax, runGroupedSelect } from './group-tree';
import { checkExpression, exposedName, expandList, orderKeys, stripItemQualifiers, stripQualifiers } from './select-scope';
import { distinctRows, selectedColumns, sortWithExpressions } from './select';
import type { SelectPlan } from './select';
import { columnNames, getTable } from './support';
import { resolveNode } from './subquery';
import { bindOuterRefs, SimpleScope } from './select-outer';
import type { InnerSource, OuterBinding } from './select-outer';
import { treeResolver } from './select-subquery';
import type { Parse } from './select-derived';
import type { IntoTarget } from './into';
import type { HostVariables } from './types';
import { compileWhereExpr } from './where';

type Tables = { [name: string]: TableDefinition };
type TableFrom = Extract<SelectStmt['from'], { kind: 'table' }>;

// Noms de colonnes inconnus au premier passage : tout nom est une colonne (seul le FROM de l'arbre sert alors)
export class AnyColumn extends Set<string> { has(): boolean { return true; } }

export const exprsOf = (stmt: SelectStmt): SqlExpr[] =>
  [...stmt.items.flatMap(i => i.kind === 'expr' ? [i.expr] : []), ...(stmt.where ? [stmt.where] : []), ...(stmt.groupBy ?? []), ...(stmt.having ? [stmt.having] : []), ...(stmt.orderBy?.flatMap(o => o.expr ? [o.expr] : []) ?? [])];

// Table seule : le cas pris en charge ici. Renvoie 'groupé' (GROUP BY, HAVING ou agrégat dans la liste), 'simple', ou undefined (chemin texte)
// joined : le FROM est une jointure (select-join.ts) et non une table seule
export function classify(stmt: SelectStmt, joined = false): 'simple' | 'groupé' | undefined {
  if (joined ? stmt.from.kind !== 'join' : stmt.from.kind !== 'table' || stmt.from.name.startsWith('__')) return undefined;
  // Un NULL seul dans la liste : le chemin texte le prend pour une colonne, on ne l'imite pas
  if (stmt.items.some(i => i.kind === 'expr' && i.expr.kind === 'literal' && i.expr.value === null)) return undefined;
  // Alias sans AS après un nombre (« 2 days », « d + 2 weeks » : durée étiquetée mal écrite) : le chemin texte refuse ces constructions
  const rightmost = (e: SqlExpr): SqlExpr => e.kind === 'binary' ? rightmost(e.right) : e;
  if (stmt.items.some(i => i.kind === 'expr' && i.noAs && rightmost(i.expr).kind === 'literal' && typeof (rightmost(i.expr) as { value: unknown }).value === 'number')) return undefined;
  const exprs = exprsOf(stmt);
  // MIN / MAX scalaires (plusieurs arguments) : non évalués ici ; un agrégat dans WHERE : refusé par le chemin texte
  if (exprs.some(hasScalarMinMax) || (stmt.where && hasAggregate(stmt.where))) return undefined;
  if (stmt.groupBy || stmt.having || stmt.items.some(i => i.kind === 'expr' && hasAggregate(i.expr))) return 'groupé';
  // Un agrégat dans ORDER BY sans groupe : le chemin texte
  return exprs.some(hasAggregate) ? undefined : 'simple';
}

// Plan du SELECT, ou undefined (construction hors périmètre, ou refus que le chemin texte formule lui-même)
export function planSimpleSelect(tables: Tables, parse: Parse, hostVars: HostVariables, distinct: boolean, outer?: OuterBinding): SelectPlan | undefined {
  let stmt: SelectStmt;
  let table: TableDefinition;
  let kind: 'simple' | 'groupé';
  try {
    // Premier passage : le FROM donne la table, donc les colonnes connues (une colonne nommée DATE ou USER n'est pas un registre) ; second : l'arbre utile
    const first = parse(new AnyColumn());
    if (!classify(first)) return undefined;
    table = getTable(tables, (first.from as TableFrom).name);
    stmt = parse(columnNames(table));
    const k = classify(stmt);
    if (!k) return undefined;
    kind = k;
  } catch {
    return undefined;   // en cas de doute (syntaxe, refus, table inconnue) le chemin texte décide, avec ses propres messages
  }
  if (kind === 'simple') return run(tables, stmt, table, prepare(tables, stmt, table, hostVars, outer), hostVars, distinct || stmt.distinct);
  // Groupé : toute erreur est laissée au chemin texte, qui a le texte écrit des éléments pour formuler ses messages (SQLCOD -119, -120, -122…)
  try {
    return runGrouped(tables, stmt, table, prepare(tables, stmt, table, hostVars, outer), hostVars, distinct || stmt.distinct);
  } catch {
    return undefined;
  }
}

// Lignes à traiter (déjà filtrées par WHERE), variables INTO, colonnes connues, résolution des sous-requêtes des expressions
export interface Prepared { rows: any[]; targets: IntoTarget[]; known: Set<string>; resolve: (expr: SqlExpr) => void }

export function intoTargets(stmt: SelectStmt, hostVars: HostVariables): IntoTarget[] {
  const targets = stmt.into ?? [];
  for (const target of targets) {
    // IBM remplit les sous-champs d'une DS entière : non simulé
    if (isDataStructure(hostVars.get(target.name))) throw new NotSupportedError(`INTO d'une structure de données entière ':${target.name}'`);
  }
  return targets;
}

// Qualifieurs retirés, INTO contrôlé, lignes retenues par WHERE
function prepare(tables: Tables, stmt: SelectStmt, table: TableDefinition, hostVars: HostVariables, outer?: OuterBinding): Prepared {
  const from = stmt.from as TableFrom;
  const exposed = exposedName(from.name, from.alias);
  const known = columnNames(table);
  // Sous-requête corrélée : les références à la requête externe deviennent des valeurs, avant la résolution des qualifieurs
  if (outer) bindOuter(stmt, [{ exposed, columns: known }], outer);
  const scope = new SimpleScope(exposed, known, outer);
  const resolve = treeResolver(tables, hostVars, scope, e => resolveNode(e, tables, hostVars, { exposed, columns: known }));
  // Qualifieurs, dans l'ordre du chemin texte : fin de l'instruction (WHERE, GROUP BY, HAVING, ORDER BY), puis liste
  if (stmt.where) stripQualifiers(stmt.where, exposed);
  stmt.groupBy?.forEach(g => stripQualifiers(g, exposed));
  if (stmt.having) stripQualifiers(stmt.having, exposed);
  stmt.orderBy?.forEach(o => { if (o.expr) stripQualifiers(o.expr, exposed); });
  stmt.items.forEach(item => stripItemQualifiers(item, exposed));
  const targets = intoTargets(stmt, hostVars);
  let rows = [...table.data];
  if (stmt.where) {
    // Texte de la condition pour les messages ; avec une requête externe, ses qualifieurs (déjà remplacés par leurs valeurs dans l'arbre) restent écrits
    const clause = ` ${outer ? stmt.whereText ?? '' : stripQualifier(stmt.whereText ?? '', { name: from.name, exposed, hasAlias: false, rest: '' } as FromTable)}`;
    rows = rows.filter(compileWhereExpr(stmt.where, clause, table, hostVars, tables, exposed, resolve));
  }
  return { rows, targets, known, resolve };
}

// Plusieurs lignes en une : groupes, agrégats, HAVING (group-tree.ts), puis DISTINCT et FETCH FIRST
export function runGrouped(tables: Tables, stmt: SelectStmt, table: TableDefinition, prepared: Prepared, hostVars: HostVariables, distinct: boolean): SelectPlan {
  const { rows, targets, known } = prepared;
  const grouped = runGroupedSelect({ stmt, list: expandList(stmt.items, table), table, rows, known, hostVars, tables });
  const plan: SelectPlan = { table, items: grouped.items, targets, hasInto: stmt.into !== undefined, rows: grouped.rows };
  if (distinct) plan.rows = distinctRows(plan);
  if (stmt.fetchFirst !== undefined) plan.rows = plan.rows.slice(0, stmt.fetchFirst);
  return plan;
}

export function run(tables: Tables, stmt: SelectStmt, table: TableDefinition, prepared: Prepared, hostVars: HostVariables, distinct: boolean): SelectPlan {
  const { targets, known, resolve } = prepared;
  let rows = prepared.rows;
  // Nom de colonne ou clé calculée (alias AS, sinon EXPRn où n est le rang dans la liste)
  const list = expandList(stmt.items, table);
  const computed: { key: string; expr: SqlExpr }[] = [];
  const items = list.map((item, i) => {
    if (item.kind !== 'expr') return '*';
    if (item.expr.kind === 'column' && !item.alias && !item.paren) return item.expr.name;
    const key = item.alias ?? `EXPR${i + 1}`;
    computed.push({ key, expr: item.expr });
    return key;
  });
  for (const { expr } of computed) {
    checkExpression(expr, known, hostVars);
    annotateLengths(expr, table, hostVars);
    resolve(expr);
  }
  if (computed.length > 0) {
    rows = rows.map(row => {
      const out = { ...row };
      for (const { key, expr } of computed) {
        const value = evaluateExpression(expr, row, hostVars);
        if (typeof value === 'boolean') throw new NotSupportedError(`Prédicat dans la liste d'un SELECT '${key}'`);
        out[key] = value;
      }
      return out;
    });
  }
  const plan: SelectPlan = { table, items, targets, hasInto: stmt.into !== undefined, rows };
  if (stmt.orderBy) {
    // Les colonnes calculées de la liste (alias) sont des clés de tri valables
    const sortable = new Set([...known, ...computed.map(c => c.key)]);
    plan.rows = sortWithExpressions(rows, orderKeys(stmt.orderBy, selectedColumns(plan), sortable), sortable, hostVars, table);
  }
  if (distinct) plan.rows = distinctRows(plan);
  if (stmt.fetchFirst !== undefined) plan.rows = plan.rows.slice(0, stmt.fetchFirst);
  return plan;
}

// Références externes de toutes les expressions du SELECT (un alias de la liste est prioritaire sur une colonne externe dans ORDER BY seulement)
export function bindOuter(stmt: SelectStmt, inner: InnerSource[], outer: OuterBinding): void {
  const aliases = new Set(stmt.items.flatMap(i => i.kind === 'expr' && i.alias ? [i.alias] : []));
  const order = stmt.orderBy?.flatMap(o => o.expr ? [o.expr] : []) ?? [];
  bindOuterRefs(exprsOf(stmt).filter(e => !order.includes(e)), inner, new Set(), outer);
  bindOuterRefs(order, inner, aliases, outer);
}
