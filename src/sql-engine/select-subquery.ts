// Sous-requêtes d'un SELECT exécuté depuis l'arbre. Le texte de la sous-requête est analysé une seule fois (puis copié pour chaque exécution : une exécution
// résout ses noms sur sa propre copie). Non corrélée : exécutée une fois. Corrélée : exécutée pour chaque ligne externe avec la portée externe passée en
// paramètre (select-outer.ts), sans réécrire le texte SQL. Si l'arbre ne couvre pas la sous-requête, repli sur le chemin texte (subquery.ts).
import { NotSupportedError } from '../errors';
import { childrenOf } from './expression';
import type { SqlExpr } from './expression';
import type { OuterBinding, Scope } from './select-outer';
import { parseSelect } from './select-parse';
import { AnyColumn } from './select-run';
import { planTreeSelect } from './select-tree';
import type { Parse } from './select-tree';
import { shapeValues, subqueryOf } from './subquery';
import type { TableDefinition } from '../context';
import type { HostVariables } from './types';

// Arbres déjà analysés, par texte puis par colonnes connues (bornés)
const parsed = new Map<string, Map<string, any>>();

export function parserOf(sql: string): Parse {
  let byKnown = parsed.get(sql);
  if (!byKnown) {
    if (parsed.size >= 500) parsed.clear();
    parsed.set(sql, byKnown = new Map());
  }
  return known => {
    const key = known === null ? 'null' : known instanceof AnyColumn ? '*' : [...known].sort().join(',');
    let stmt = byKnown!.get(key);
    if (!stmt) byKnown!.set(key, stmt = parseSelect(sql, known));
    return structuredClone(stmt);
  };
}

// Résolveur des sous-requêtes d'une expression du SELECT dont la portée est `scope`. fallback : sous-requête que l'arbre ne couvre pas
export function treeResolver(tables: { [name: string]: TableDefinition }, hostVars: HostVariables, scope: Scope, fallback: (expr: SqlExpr) => void): (expr: SqlExpr) => void {
  const resolve = (expr: SqlExpr): void => {
    const sub = subqueryOf(expr);
    if (sub) {
      const exists = expr.kind === 'exists';
      const scalar = expr.kind === 'subquery';
      const width = sub.wide === true ? (expr as { items: unknown[] }).items.length : 0;
      const parse = parserOf(sub.sql);
      const instance = (row: any): { used: boolean; values: any[] } | undefined => {
        const binding: OuterBinding = { scope, row, used: false };
        const plan = planTreeSelect(tables, parse, hostVars, false, binding);
        return plan && { used: binding.used, values: shapeValues(plan, exists, scalar, width) };
      };
      // Essai avec une ligne externe vide : les erreurs sortent dès la compilation ; une sous-requête qui ne lit rien d'externe n'est exécutée qu'une fois
      let trial: ReturnType<typeof instance>;
      try {
        trial = instance({});
      } catch (error) {
        if (error instanceof Error && /^Colonne inconnue/.test(error.message)) {
          throw new NotSupportedError(`Sous-requête corrélée à cet endroit ou colonne inconnue : ${error.message.replace(/^Colonne inconnue:\s*/, '')}`);
        }
        throw error;
      }
      if (!trial) fallback(expr);
      else if (trial.used) sub.bind = row => instance(row)?.values ?? failed(sub.sql);
      else sub.values = trial.values;
    }
    childrenOf(expr).forEach(resolve);
  };
  return resolve;
}

const failed = (sql: string): never => { throw new NotSupportedError(`Sous-requête corrélée hors du périmètre de l'arbre : ${sql}`); };
