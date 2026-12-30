// Point d'entrée d'un SELECT écrit en texte : SELECT simple (arbre de select-parse.ts, select-tree.ts) ou fullselect (select-setop.ts).
// Les arbres déjà analysés sont conservés par texte (puis, pour un SELECT, par colonnes connues) : une sous-requête corrélée est exécutée pour chaque ligne externe.
import type { TableDefinition } from '../context';
import type { Query } from './select-ast';
import type { OuterBinding } from './select-outer';
import { parseSelect } from './select-parse';
import { parseFullselect } from './select-parse-setop';
import { AnyColumn } from './select-run';
import { planQuery } from './select-setop';
import type { SelectPlan } from './select';
import { planTreeSelect } from './select-tree';
import type { Parse } from './select-tree';
import type { HostVariables } from './types';

const MAX_CACHED = 500;
const parsed = new Map<string, Map<string, any>>();
const queries = new Map<string, Query | null>();

// Analyseur d'un SELECT simple : l'arbre est analysé une seule fois par texte et par jeu de colonnes connues, puis copié (une exécution résout ses noms sur sa copie)
export function parserOf(sql: string): Parse {
  let byKnown = parsed.get(sql);
  if (!byKnown) {
    if (parsed.size >= MAX_CACHED) parsed.clear();
    parsed.set(sql, byKnown = new Map());
  }
  return known => {
    const key = known === null ? 'null' : known instanceof AnyColumn ? '*' : [...known].sort().join(',');
    let stmt = byKnown!.get(key);
    if (!stmt) byKnown!.set(key, stmt = parseSelect(sql, known));
    return structuredClone(stmt);
  };
}

// Fullselect du texte ; null si c'est un SELECT simple
export function queryOf(sql: string): Query | null {
  if (!/^\s*\(|\b(UNION|INTERSECT|EXCEPT)\b/i.test(sql)) return null;
  let query = queries.get(sql);
  if (query === undefined) {
    if (queries.size >= MAX_CACHED) queries.clear();
    queries.set(sql, query = parseFullselect(sql));
  }
  return query;
}

export function planStatement(tables: { [name: string]: TableDefinition }, sql: string, hostVars: HostVariables, distinct: boolean, outer?: OuterBinding): SelectPlan {
  const query = queryOf(sql);
  return query ? planQuery(tables, query, hostVars, distinct, outer) : planTreeSelect(tables, parserOf(sql), hostVars, distinct, outer);
}
