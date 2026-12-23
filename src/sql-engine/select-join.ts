// Exécution d'un SELECT à plusieurs sources (FROM a JOIN b ..., a, b) depuis l'arbre de select-parse.ts, groupé ou non.
// Les lignes jointes sont construites ici (INNER / LEFT / RIGHT / FULL / CROSS, ON, USING) ; les noms sont résolus par select-join-scope.ts ;
// le reste (liste, ORDER BY, groupes, DISTINCT, FETCH FIRST) est celui d'une table seule (select-run.ts) sur la table virtuelle des lignes jointes.
// Hors périmètre, donc laissé au chemin texte : jointure imbriquée à droite ou entre parenthèses, sous-requête dans une condition ON.
// Les tables dérivées sont matérialisées avant (select-derived.ts) ; une sous-requête de WHERE ou de la liste voit la jointure comme portée.
// Une erreur de résolution des noms sort telle quelle ; toute autre erreur renvoie undefined (le chemin texte les formule avec ses messages).
import type { TableDefinition } from '../context';
import type { SqlExpr } from './expression';
import { compileWhereExpr } from './where';
import type { FromItem, JoinType, SelectStmt } from './select-ast';
import { bindOuter } from './select-run';
import { bindOuterRefs } from './select-outer';
import type { OuterBinding } from './select-outer';
import { treeResolver } from './select-subquery';
import type { Parse } from './select-derived';
import { JoinScope, columnKey, isScopeError } from './select-join-scope';
import { exposedName } from './select-scope';
import { AnyColumn, classify, exprsOf, intoTargets, run, runGrouped } from './select-run';
import type { SelectPlan } from './select';
import { columnNames, getTable, tableColumnNames } from './support';
import type { HostVariables } from './types';

type Tables = { [name: string]: TableDefinition };
type TableRef = Extract<FromItem, { kind: 'table' }>;
interface Step { type: JoinType; ref: TableRef; on?: SqlExpr; using?: string[] }

// FROM en chaîne de gauche à droite : une table puis des jointures dont la droite est une table ; undefined sinon
function chain(from: FromItem): { first: TableRef; steps: Step[] } | undefined {
  if (from.kind === 'table') return from.name.startsWith('__') ? undefined : { first: from, steps: [] };
  if (from.kind !== 'join' || from.paren || from.right.kind !== 'table' || from.right.name.startsWith('__')) return undefined;
  const left = chain(from.left);
  if (!left) return undefined;
  return { first: left.first, steps: [...left.steps, { type: from.type, ref: from.right, ...(from.on && { on: from.on }), ...(from.using && { using: from.using }) }] };
}

// Lignes d'une source : une clé par colonne (valeur absente = NULL)
function sourceRows(rank: number, columns: string[], table: TableDefinition): any[] {
  return table.data.map(row => {
    const keys = new Map(Object.keys(row).map(k => [k.toUpperCase(), k]));
    return Object.fromEntries(columns.map(c => [columnKey(rank, c), row[keys.get(c) ?? c] ?? null]));
  });
}

// Jointure de la source de droite aux lignes déjà jointes : ON décide des paires, une ligne sans paire est conservée (complétée de NULL) par LEFT, RIGHT, FULL
function joinRows(type: JoinType, rows: any[], right: any[], leftNull: any, rightNull: any, predicate?: (row: any) => boolean): any[] {
  const matches = (left: any, r: any): any | undefined => {
    const row = { ...left, ...r };
    return !predicate || predicate(row) ? row : undefined;
  };
  if (type === 'FULL') {
    const paired = new Set<number>();
    const joined = rows.flatMap(left => {
      const pairs = right.flatMap((r, i) => {
        const row = matches(left, r);
        if (row) paired.add(i);
        return row ?? [];
      });
      return pairs.length > 0 ? pairs : [{ ...left, ...rightNull }];
    });
    return [...joined, ...right.flatMap((r, i) => paired.has(i) ? [] : [{ ...leftNull, ...r }])];
  }
  if (type === 'RIGHT') {
    return right.flatMap(r => {
      const pairs = rows.flatMap(left => matches(left, r) ?? []);
      return pairs.length > 0 ? pairs : [{ ...leftNull, ...r }];
    });
  }
  return rows.flatMap(left => {
    const pairs = right.flatMap(r => matches(left, r) ?? []);
    return pairs.length > 0 || type !== 'LEFT' ? pairs : [{ ...left, ...rightNull }];
  });
}

export function planJoinSelect(tables: Tables, parse: Parse, hostVars: HostVariables, distinct: boolean, outer?: OuterBinding): SelectPlan | undefined {
  let stmt: SelectStmt;
  let shape: NonNullable<ReturnType<typeof chain>>;
  let kind: 'simple' | 'groupé';
  try {
    // Premier passage : le FROM donne les tables, donc les colonnes connues (une colonne nommée DATE n'est pas un registre) ; second : l'arbre utile
    const first = parse(new AnyColumn());
    if (first.from.kind !== 'join') return undefined;
    const firstShape = chain(first.from);
    if (!firstShape) return undefined;
    const known = new Set<string>();
    for (const ref of [firstShape.first, ...firstShape.steps.map(s => s.ref)]) columnNames(getTable(tables, ref.name)).forEach(c => known.add(c));
    stmt = parse(known);
    const k = classify(stmt, true);
    const s = chain(stmt.from);
    if (!k || !s) return undefined;
    shape = s;
    kind = k;
  } catch {
    return undefined;
  }
  try {
    return execute(tables, stmt, shape, kind, hostVars, distinct || stmt.distinct, outer);
  } catch (error) {
    if (isScopeError(error)) throw error;
    return undefined;
  }
}

function execute(tables: Tables, stmt: SelectStmt, shape: NonNullable<ReturnType<typeof chain>>, kind: 'simple' | 'groupé', hostVars: HostVariables, distinct: boolean, outer?: OuterBinding): SelectPlan {
  const scope = new JoinScope();
  scope.outer = outer;
  if (outer) {
    // Sous-requête corrélée : références à la requête externe remplacées par leurs valeurs, avant la résolution des noms de la jointure
    const inner = [shape.first, ...shape.steps.map(s => s.ref)].map(ref => { const t = getTable(tables, ref.name); return { exposed: exposedName(ref.name, ref.alias), columns: tableColumnNames(t) }; });
    bindOuterRefs(shape.steps.flatMap(s => s.on ? [s.on] : []), inner, new Set(), outer);
    bindOuter(stmt, inner, outer);
  }
  const addSource = (ref: TableRef): any[] => {
    const table = getTable(tables, ref.name);
    const columns = tableColumnNames(table);
    return sourceRows(scope.add(exposedName(ref.name, ref.alias), columns, table), columns, table);
  };
  let rows = addSource(shape.first);
  for (const step of shape.steps) {
    const leftNull = scope.nullRow(0);   // colonnes des sources déjà jointes, à NULL (RIGHT JOIN)
    const right = addSource(step.ref);
    const rightNull = scope.nullRow(scope.sources.length - 1);   // colonnes de la nouvelle source, à NULL (LEFT JOIN)
    let predicate: ((row: any) => boolean) | undefined;
    if (step.type !== 'CROSS') {
      if (step.using) scope.usingJoins++;
      const condition = step.using ? scope.usingCondition(step.using) : step.on!;
      if (!step.using) scope.resolve(condition);
      predicate = compileWhereExpr(condition, '', scope.virtual([]), hostVars);
    }
    rows = joinRows(step.type, rows, right, leftNull, rightNull, predicate);
  }
  const table = scope.virtual(rows);
  // Noms, dans l'ordre du chemin texte : fin de l'instruction (WHERE, GROUP BY, HAVING, ORDER BY), puis liste ; ORDER BY : un nom nu est d'abord un alias de la liste
  const aliases = new Set(stmt.items.flatMap(i => i.kind === 'expr' && i.alias ? [i.alias] : []));
  if (stmt.where) scope.resolve(stmt.where);
  stmt.groupBy?.forEach(g => scope.resolve(g));
  if (stmt.having) scope.resolve(stmt.having);
  stmt.orderBy?.forEach(o => { if (o.expr) scope.resolve(o.expr, aliases); });
  stmt.items = scope.resolveItems(stmt.items);
  const known = columnNames(table);
  const resolve = treeResolver(tables, hostVars, scope, () => { throw new Error('Sous-requête hors du périmètre de l\'arbre'); });   // repli : le chemin texte (planJoinSelect renvoie undefined)
  const kept = stmt.where ? rows.filter(compileWhereExpr(stmt.where, stmt.whereText ?? '', table, hostVars, tables, undefined, resolve)) : rows;
  const prepared = { rows: kept, targets: intoTargets(stmt, hostVars), known, resolve };
  return kind === 'simple' ? run(tables, stmt, table, prepared, hostVars, distinct) : runGrouped(tables, stmt, table, prepared, hostVars, distinct);
}
