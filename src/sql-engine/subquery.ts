// Sous-requêtes. Non corrélée : exécutée une seule fois, avant le balayage des lignes de la requête externe.
// Corrélée (elle référence une colonne de la requête externe) : réexécutée pour chaque ligne externe, les références à la ligne
// externe étant remplacées par leurs valeurs (littéraux). Une colonne se résout d'abord dans la sous-requête, puis dans la requête externe.
import type { TableDefinition } from '../context';
import { NotSupportedError } from '../errors';
import { childrenOf } from './expression';
import type { SqlExpr } from './expression';
import { planSelect, selectedColumns } from './select';
import type { SelectPlan } from './select';
import { SqlError } from './types';
import type { HostVariables } from './types';

type Tables = { [name: string]: TableDefinition };
type Value = string | number | boolean | null;

// Requête externe : nom exposé (alias, sinon nom de la table) et colonnes (majuscules)
export interface Outer { exposed: string; columns: Set<string> }

const literal = (v: any): string =>
  v === null || v === undefined ? 'NULL' : typeof v === 'number' ? (v < 0 ? `(${v})` : String(v)) : typeof v === 'boolean' ? (v ? '1' : '0')
    : `'${String(v).replace(/'/g, "''")}'`;

const valueOf = (row: any, column: string): any => {
  const key = Object.keys(row).find(k => k.toUpperCase() === column);
  return key === undefined ? null : row[key];
};

// Noms de tables et alias déclarés par la sous-requête (un qualifieur identique à celui de la requête externe désigne alors la sous-requête)
const innerNames = (sql: string): Set<string> => new Set([...sql.matchAll(/\b(?:FROM|JOIN)\s+(?:\w+[./])?(\w+)(?:\s+(?:AS\s+)?(\w+))?/gi)]
  .flatMap(m => [m[1], m[2]]).filter(Boolean).map(n => n.toUpperCase()));

// Remplace, hors littéraux, « exposé.COL » et les colonnes sans qualifieur `bare` par les valeurs de `row`
function bindOuter(sql: string, outer: Outer, qualified: boolean, bare: Set<string>, row: any): string {
  return sql.split(/('(?:[^']|'')*')/).map((part, i) => {
    if (i % 2 === 1) return part;
    let text = part;
    if (qualified) {
      text = text.replace(new RegExp(`(?<![\\w$#@.:])${outer.exposed}\\.([A-Za-z_][\\w$#@]*)`, 'gi'), (found, column: string) =>
        outer.columns.has(column.toUpperCase()) ? literal(valueOf(row, column.toUpperCase())) : found);
    }
    for (const name of bare) text = text.replace(new RegExp(`(?<![\\w$#@.:])${name}(?![\\w$#@.(])`, 'gi'), () => literal(valueOf(row, name)));
    return text;
  }).join('');
}

// Remplit `values` (sous-requête non corrélée) ou `bind` (corrélée) de chaque sous-requête de l'arbre.
// `values` : EXISTS : une valeur par ligne ; autres : première et seule colonne
export function resolveSubqueries(expr: SqlExpr, tables: Tables | undefined, hostVars: HostVariables, outer?: Outer): void {
  resolveNode(expr, tables, hostVars, outer);
  childrenOf(expr).forEach(child => resolveSubqueries(child, tables, hostVars, outer));
}

// La sous-requête du nœud lui-même (pas de ses enfants), par le texte : chemin de INSERT / UPDATE / DELETE, et repli du chemin de l'arbre (select-subquery.ts)
export function resolveNode(expr: SqlExpr, tables: Tables | undefined, hostVars: HostVariables, outer?: Outer): void {
  const sub = subqueryOf(expr);
  if (sub) {
    if (!tables) throw new NotSupportedError('Sous-requête à cet endroit');
    const exists = expr.kind === 'exists';
    const scalar = expr.kind === 'subquery';
    const compute = (sql: string) => run(sql, tables, hostVars, exists, scalar, sub.wide === true ? (expr as { items: unknown[] }).items.length : 0);
    const bare = new Set<string>();
    const qualified = outer !== undefined && !innerNames(sub.sql).has(outer.exposed.toUpperCase())
      && new RegExp(`(?<![\\w$#@.:])${outer.exposed}\\.([A-Za-z_][\\w$#@]*)`, 'gi').test(sub.sql);
    try {
      if (outer) {
        // Essai avec une ligne externe de NULL : une colonne inconnue de la sous-requête mais présente dans la requête externe est une référence externe
        const empty = Object.fromEntries([...outer.columns].map(c => [c, null]));
        for (;;) {
          try {
            compute(bindOuter(sub.sql, outer, qualified, bare, empty));
            break;
          } catch (error) {
            const unknown = error instanceof Error ? /^Colonne inconnue:\s*(\w+)/.exec(error.message)?.[1]?.toUpperCase() : undefined;
            if (unknown === undefined || !outer.columns.has(unknown) || bare.has(unknown)) throw error;
            bare.add(unknown);
          }
        }
      }
      if (outer && (qualified || bare.size > 0)) sub.bind = row => compute(bindOuter(sub.sql, outer, qualified, bare, row));
      else sub.values = compute(sub.sql);
    } catch (error) {
      if (outer?.exposed.startsWith('__') && error instanceof Error && /^Qualifieur inconnu/.test(error.message)) {
        throw new NotSupportedError('Sous-requête corrélée dans une requête à plusieurs tables');
      }
      if (error instanceof Error && /^Colonne inconnue/.test(error.message)) {
        throw new NotSupportedError(`Sous-requête corrélée à cet endroit ou colonne inconnue : ${error.message.replace(/^Colonne inconnue:\s*/, '')}`);
      }
      throw error;
    }
  }
}

export const subqueryOf = (expr: SqlExpr) =>
  expr.kind === 'subquery' || expr.kind === 'exists' || expr.kind === 'quantified' || expr.kind === 'in' || expr.kind === 'rowIn' ? expr.sub : undefined;

function run(sql: string, tables: Tables, hostVars: HostVariables, anyColumns: boolean, scalar: boolean, width: number): any[] {
  return shapeValues(planSelect(tables, sql, hostVars), anyColumns, scalar, width);
}

// Valeurs d'une sous-requête : une par ligne pour EXISTS, la première colonne pour les autres, width colonnes pour une comparaison de lignes
export function shapeValues(plan: SelectPlan, anyColumns: boolean, scalar: boolean, width: number): any[] {
  const columns = selectedColumns(plan);
  if (anyColumns) return plan.rows.map(() => 1);
  if (width > 0) {
    if (columns.length !== width) throw new SqlError('Le nombre de colonnes de la sous-requête diffère de celui de la ligne comparée', -104, '42601');
    return plan.rows.map(row => columns.map(key => {
      const actual = Object.keys(row).find(k => k.toUpperCase() === key.toUpperCase());
      const v = actual === undefined ? null : row[actual];
      return v === undefined ? null : v;
    }));
  }
  if (columns.length !== 1) throw new SqlError('La sous-requête doit renvoyer une seule colonne', -412, '42823');
  const key = columns[0];
  const values = plan.rows.map(row => {
    const actual = Object.keys(row).find(k => k.toUpperCase() === key.toUpperCase());
    const v = actual === undefined ? null : row[actual];
    return v === undefined ? null : v;
  });
  if (scalar && values.length > 1) throw new SqlError('La sous-requête scalaire renvoie plusieurs lignes', -811, '21000');
  return values;
}

// Sous-requête du nœud, non corrélée (aucune portée externe) : INSERT / UPDATE / DELETE et HAVING, quand l'arbre ne la couvre pas
export function resolveUncorrelated(expr: SqlExpr, tables: Tables | undefined, hostVars: HostVariables): void {
  const sub = subqueryOf(expr);
  if (!sub) return;
  if (!tables) throw new NotSupportedError('Sous-requête à cet endroit');
  try {
    sub.values = run(sub.sql, tables, hostVars, expr.kind === 'exists', expr.kind === 'subquery', sub.wide === true ? (expr as { items: unknown[] }).items.length : 0);
  } catch (error) {
    if (error instanceof Error && /^Colonne inconnue/.test(error.message)) {
      throw new NotSupportedError(`Sous-requête corrélée à cet endroit ou colonne inconnue : ${error.message.replace(/^Colonne inconnue:\s*/, '')}`);
    }
    throw error;
  }
}
