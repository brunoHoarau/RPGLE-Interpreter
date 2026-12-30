// Exécution d'un SELECT sur une seule source (table, ou table dérivée déjà matérialisée par select-derived.ts), groupé ou non, à partir de l'arbre de select-parse.ts.
// Le résultat est un SelectPlan : les lignes de la table, complétées des colonnes calculées.
import type { TableDefinition } from '../context';
import { isDataStructure } from '../datatypes';
import { NotSupportedError } from '../errors';
import { evaluateExpression } from './evaluate';
import type { SqlExpr } from './expression';
import { annotateLengths } from './length';
import type { SelectStmt } from './select-ast';
import { hasAggregate, runGroupedSelect, scalarMinMax } from './group-tree';
import { checkExpression, exposedName, expandList, orderKeys, stripItemQualifiers, stripQualifiers, unqualifiedText } from './select-scope';
import { distinctRows, selectedColumns, sortWithExpressions } from './select';
import type { SelectPlan } from './select';
import { columnNames, getTable } from './support';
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

// 'groupé' : GROUP BY, HAVING ou agrégat dans la liste ; sinon 'simple'
export function classify(stmt: SelectStmt): 'simple' | 'groupé' {
  // Un nombre suivi d'un mot sans AS (« 2 days », « d + 2 weeks » : durée étiquetée mal écrite) n'est pas un alias : expression non reconnue
  const rightmost = (e: SqlExpr): SqlExpr => e.kind === 'binary' ? rightmost(e.right) : e;
  const scalar = exprsOf(stmt).map(scalarMinMax).find(Boolean);
  if (scalar) throw new NotSupportedError(`Expression SQL près de ',' : ${scalar}`);
  for (const item of stmt.items) {
    // NULL nu dans la liste : typage et liaison INTO (indicateur) non spécifiés ici, donc refusé (jamais -1 ni -305)
    if (item.kind === 'expr' && item.expr.kind === 'literal' && item.expr.value === null) throw new NotSupportedError("Liste de SELECT 'NULL'");
    if (item.kind === 'expr' && item.noAs && rightmost(item.expr).kind === 'literal' && typeof (rightmost(item.expr) as { value: unknown }).value === 'number') {
      throw new NotSupportedError(`Expression SQL près de '${item.noAs.split(/\s+/).pop()}' : ${item.noAs}`);
    }
  }
  return stmt.groupBy || stmt.having || stmt.items.some(i => i.kind === 'expr' && hasAggregate(i.expr)) ? 'groupé' : 'simple';
}

// Plan du SELECT d'une table seule ; undefined si le FROM est une jointure (select-join.ts)
export function planSimpleSelect(tables: Tables, parse: Parse, hostVars: HostVariables, distinct: boolean, outer?: OuterBinding): SelectPlan | undefined {
  // Premier passage : le FROM donne la table, donc les colonnes connues (une colonne nommée DATE ou USER n'est pas un registre) ; second : l'arbre utile
  const first = parse(new AnyColumn());
  if (first.from.kind !== 'table') return undefined;
  const table = getTable(tables, first.from.name);
  const stmt = parse(columnNames(table));
  const prepared = prepare(tables, stmt, table, hostVars, outer);
  return (classify(stmt) === 'simple' ? run : runGrouped)(tables, stmt, table, prepared, hostVars, distinct || stmt.distinct);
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
  if (outer) bindStatementOuter(stmt, [{ exposed, columns: known }], outer);
  const scope = new SimpleScope(exposed, known, outer);
  const resolve = treeResolver(tables, hostVars, scope);
  // Qualifieurs, dans l'ordre : fin de l'instruction (WHERE, GROUP BY, HAVING, ORDER BY), puis liste
  if (stmt.where) stripQualifiers(stmt.where, exposed);
  stmt.groupBy?.forEach(g => stripQualifiers(g, exposed));
  if (stmt.having) stripQualifiers(stmt.having, exposed);
  stmt.orderBy?.forEach(o => { if (o.expr) stripQualifiers(o.expr, exposed); });
  stmt.items.forEach(item => stripItemQualifiers(item, exposed));
  const targets = intoTargets(stmt, hostVars);
  let rows = [...table.data];
  if (stmt.where) {
    // Texte de la condition pour les messages ; avec une requête externe, ses qualifieurs (déjà remplacés par leurs valeurs dans l'arbre) restent écrits
    const clause = ` ${outer ? stmt.whereText ?? '' : unqualifiedText(stmt.whereText ?? '', exposed)}`;
    rows = rows.filter(compileWhereExpr(stmt.where, clause, table, hostVars, resolve));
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
export function bindStatementOuter(stmt: SelectStmt, inner: InnerSource[], outer: OuterBinding): void {
  const aliases = new Set(stmt.items.flatMap(i => i.kind === 'expr' && i.alias ? [i.alias] : []));
  const order = stmt.orderBy?.flatMap(o => o.expr ? [o.expr] : []) ?? [];
  bindOuterRefs(exprsOf(stmt).filter(e => !order.includes(e)), inner, new Set(), outer);
  bindOuterRefs(order, inner, aliases, outer);
}
