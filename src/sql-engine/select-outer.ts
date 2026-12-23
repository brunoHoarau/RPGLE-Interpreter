// Portée externe d'une sous-requête corrélée. Un SELECT expose à ses sous-requêtes une portée (Scope) : à partir d'un qualifieur éventuel et d'un nom,
// elle renvoie de quoi lire la valeur dans la ligne courante de ce SELECT. La sous-requête est exécutée pour une ligne externe donnée
// (OuterBinding) : ses références externes (nom introuvable dans ses propres sources, présent dans la portée externe) sont remplacées, sur l'arbre,
// par la valeur de la ligne externe. Aucun texte SQL n'est réécrit. Les portées s'enchaînent : une sous-requête de sous-requête voit la requête la plus externe.
import { childrenOf } from './expression';
import type { SqlExpr } from './expression';
import { SqlError } from './types';

export type Getter = (row: any) => unknown;
export interface Scope { lookup(qualifier: string | undefined, name: string): Getter | undefined }
export interface OuterBinding { scope: Scope; row: any; used: boolean }   // used : la sous-requête a lu au moins une valeur externe (elle est corrélée)
export interface InnerSource { exposed: string; columns: Set<string> | string[] }

export const QUALIFIED = /^([A-Za-z_][\w$#@]*)\.(.+)$/;

// Valeur d'une colonne (nom en majuscules) dans une ligne de table, NULL si la ligne n'a pas la clé
export function rowValue(row: any, column: string): any {
  const key = Object.keys(row).find(k => k.toUpperCase() === column);
  return key === undefined ? null : row[key];
}

// Nom trouvé dans la portée externe de ce SELECT : la valeur est lue maintenant (ligne externe courante), la sous-requête la verra constante
export function viaOuter(outer: OuterBinding | undefined, qualifier: string | undefined, name: string): Getter | undefined {
  const getter = outer?.scope.lookup(qualifier, name);
  if (!getter) return undefined;
  outer!.used = true;
  const value = getter(outer!.row);
  return () => value;
}

// Portée d'un SELECT sur une seule table
export class SimpleScope implements Scope {
  constructor(private readonly exposed: string, private readonly columns: Set<string>, private readonly outer?: OuterBinding) {}
  lookup(qualifier: string | undefined, name: string): Getter | undefined {
    if (qualifier === undefined || qualifier === this.exposed) {
      if (this.columns.has(name)) return row => rowValue(row, name);
      if (qualifier !== undefined) return undefined;
    }
    return viaOuter(this.outer, qualifier, name);
  }
}

const literalOf = (value: unknown): SqlExpr => {
  if (value === null || value === undefined) return { kind: 'literal', value: null };
  if (typeof value === 'boolean') return { kind: 'literal', value: value ? 1 : 0, numText: value ? '1' : '0' };
  if (typeof value === 'number') {
    const text = String(Math.abs(value));
    return value < 0 ? { kind: 'unary', op: '-', operand: { kind: 'literal', value: -value, numText: text } } : { kind: 'literal', value, numText: text };
  }
  return { kind: 'literal', value: String(value) };
};

// Remplace, sur place, les colonnes de `exprs` que `inner` ne possède pas et que la portée externe possède, par la valeur de la ligne externe.
// aliases : noms (AS) de la liste du SELECT, prioritaires sur une colonne externe quand le nom est nu (ORDER BY).
export function bindOuterRefs(exprs: SqlExpr[], inner: InnerSource[], aliases: Set<string>, outer: OuterBinding): void {
  const owns = (qualifier: string | undefined, name: string): boolean =>
    qualifier === undefined ? aliases.has(name) || inner.some(s => (s.columns instanceof Set ? s.columns.has(name) : s.columns.includes(name)))
      : inner.some(s => s.exposed === qualifier);
  const visit = (e: SqlExpr): void => {
    if (e.kind !== 'column') { childrenOf(e).forEach(visit); return; }
    const m = QUALIFIED.exec(e.name);
    const [qualifier, name] = m ? [m[1], m[2]] : [undefined, e.name];
    if (owns(qualifier, name)) return;
    const getter = outer.scope.lookup(qualifier, name);
    if (!getter) return;
    outer.used = true;
    for (const k of Object.keys(e)) delete (e as any)[k];
    Object.assign(e, literalOf(getter(outer.row)));
  };
  exprs.forEach(visit);
}

export const ambiguous = (name: string): SqlError => new SqlError(`Colonne ambiguë: ${name}`, -203, '42702');
