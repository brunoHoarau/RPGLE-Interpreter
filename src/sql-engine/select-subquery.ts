// Sous-requêtes d'un SELECT exécuté depuis l'arbre. Le texte de la sous-requête est analysé une seule fois (puis copié pour chaque exécution : une exécution
// résout ses noms sur sa propre copie). Non corrélée : exécutée une fois. Corrélée : exécutée pour chaque ligne externe avec la portée externe passée en
// paramètre (select-outer.ts), sans réécrire le texte SQL.
import { NotSupportedError } from '../errors';
import { childrenOf } from './expression';
import type { SqlExpr } from './expression';
import type { OuterBinding, Scope } from './select-outer';
import { planStatement } from './select-query';
import { shapeValues, subqueryOf } from './subquery';
import type { TableDefinition } from '../context';
import type { HostVariables } from './types';

// Résolveur des sous-requêtes d'une expression du SELECT dont la portée est `scope`
export function treeResolver(tables: { [name: string]: TableDefinition }, hostVars: HostVariables, scope: Scope): (expr: SqlExpr) => void {
  const resolve = (expr: SqlExpr): void => {
    const sub = subqueryOf(expr);
    if (sub) {
      const exists = expr.kind === 'exists';
      const scalar = expr.kind === 'subquery';
      const width = sub.wide === true ? (expr as { items: unknown[] }).items.length : 0;
      const instance = (row: any): { used: boolean; values: any[] } => {
        const binding: OuterBinding = { scope, row, used: false };
        const values = shapeValues(planStatement(tables, sub.sql, hostVars, false, binding), exists, scalar, width);
        return { used: binding.used, values };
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
      if (trial.used) sub.bind = row => instance(row).values;
      else sub.values = trial.values;
    }
    childrenOf(expr).forEach(resolve);
  };
  return resolve;
}
