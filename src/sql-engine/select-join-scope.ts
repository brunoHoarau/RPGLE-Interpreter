// Portée d'un SELECT à plusieurs sources (jointures) : chaque colonne est résolue une seule fois, sur l'arbre, en (rang de source, colonne).
// Une ligne jointe est un objet plat dont la clé de chaque colonne est « <rang>#<COLONNE> » (le rang et le « # » ne peuvent pas
// ressembler à un nom de colonne SQL) ; les nœuds « colonne » de l'arbre reçoivent cette clé, aucun texte SQL n'est réécrit.
import type { TableDefinition } from '../context';
import { NotSupportedError } from '../errors';
import { childrenOf } from './expression';
import type { SqlExpr } from './expression';
import type { SelectItem } from './select-ast';
import { ambiguous, viaOuter } from './select-outer';
import type { Getter, OuterBinding, Scope } from './select-outer';
import { SqlError } from './types';

export interface JoinSource { exposed: string; columns: string[]; types: Map<string, string | undefined> }   // types : type déclaré (tables.json) de chaque colonne

// Erreurs de résolution des noms : elles sortent telles quelles ; toute autre erreur du chemin de l'arbre laisse le chemin texte décider
const scopeErrors = new WeakSet<object>();
export const isScopeError = (e: unknown): boolean => typeof e === 'object' && e !== null && scopeErrors.has(e);
const scopeError = <T extends Error>(e: T): T => { scopeErrors.add(e); return e; };

export const columnKey = (rank: number, column: string): string => `${rank}#${column}`;
const columnRef = (rank: number, column: string): SqlExpr => ({ kind: 'column', name: columnKey(rank, column) });

export class JoinScope implements Scope {
  outer?: OuterBinding;   // requête externe, si ce SELECT est lui-même une sous-requête corrélée
  readonly sources: JoinSource[] = [];
  readonly using = new Map<string, number[]>();   // colonne de USING -> rangs des sources fusionnées
  usingJoins = 0;

  // Ajoute une source ; renvoie son rang. Deux sources de même nom exposé : -212
  add(exposed: string, columns: string[], table: TableDefinition): number {
    if (this.sources.some(s => s.exposed === exposed)) throw scopeError(new SqlError(`Nom de corrélation en double : ${exposed}`, -212, '42712'));
    return this.sources.push({ exposed, columns, types: new Map(table.columns.map(c => [c.name.toUpperCase(), c.type])) }) - 1;
  }

  // Table virtuelle des lignes jointes : colonnes (clé, type) de toutes les sources dans l'ordre du FROM
  virtual(data: any[]): TableDefinition {
    return { columns: this.sources.flatMap((s, rank) => s.columns.map(c => ({ name: columnKey(rank, c), type: s.types.get(c) }) as any)), data };
  }

  // Ligne dont toutes les colonnes des sources de rang >= from sont NULL (côté non apparié d'une jointure externe)
  nullRow(from: number): any {
    return Object.fromEntries(this.sources.flatMap((s, rank) => rank < from ? [] : s.columns.map(c => [columnKey(rank, c), null])));
  }

  private merged(column: string): SqlExpr {
    return { kind: 'call', name: 'COALESCE', args: this.using.get(column)!.map(rank => columnRef(rank, column)) };
  }

  // Condition de USING (c1, c2) : égalité entre la table de gauche (ou la fusion déjà faite) et la dernière source
  usingCondition(names: string[]): SqlExpr {
    const rank = this.sources.length - 1;
    const terms = names.map((column): SqlExpr => {
      const owners = this.sources.slice(0, rank).flatMap((s, i) => s.columns.includes(column) ? [i] : []);
      const left = this.using.get(column) ?? owners;
      if (left.length === 0 || !this.sources[rank].columns.includes(column)) throw scopeError(new SqlError(`Colonne inconnue: ${column}`, -206, '42703'));
      if (left.length > 1 && !this.using.has(column)) throw scopeError(new SqlError(`Colonne ambiguë: ${column}`, -203, '42702'));
      const leftExpr = left.length > 1 ? this.merged(column) : columnRef(left[0], column);
      this.using.set(column, [...left, rank]);
      return { kind: 'binary', op: '=', left: leftExpr, right: columnRef(rank, column) };
    });
    return terms.reduce((a, b): SqlExpr => ({ kind: 'binary', op: 'and', left: a, right: b }));
  }

  // Lecture d'une colonne de la jointure par une sous-requête : (qualifieur, nom) -> valeur dans la ligne jointe ; un nom absent est cherché dans la requête externe
  lookup(qualifier: string | undefined, name: string): Getter | undefined {
    if (qualifier !== undefined) {
      const rank = this.sources.findIndex(s => s.exposed === qualifier);
      if (rank < 0) return viaOuter(this.outer, qualifier, name);
      if (!this.sources[rank].columns.includes(name)) return undefined;
      if (this.using.get(name)?.includes(rank)) throw scopeError(new NotSupportedError(`Référence qualifiée ${qualifier}.${name} à une colonne de USING`));
      const key = columnKey(rank, name);
      return row => row[key] ?? null;
    }
    const ranks = this.using.get(name) ?? this.sources.flatMap((s, rank) => s.columns.includes(name) ? [rank] : []);
    if (ranks.length === 0) return viaOuter(this.outer, qualifier, name);
    if (ranks.length > 1 && !this.using.has(name)) throw scopeError(ambiguous(name));
    const keys = ranks.map(rank => columnKey(rank, name));
    return row => keys.map(k => row[k]).find(v => v !== undefined && v !== null) ?? null;
  }

  // Résout, sur place, les colonnes de l'expression. aliases : noms (AS) de la liste du SELECT, prioritaires sur les colonnes quand le nom est nu (ORDER BY).
  // Une colonne nue de USING désigne COALESCE des colonnes fusionnées ; une colonne qualifiée de USING est refusée.
  resolve(e: SqlExpr, aliases?: Set<string>): void {
    if (e.kind !== 'column') { childrenOf(e).forEach(c => this.resolve(c, aliases)); return; }
    const qualified = /^([A-Za-z_][\w$#@]*)\.(.+)$/.exec(e.name);
    if (qualified) {
      const [, corr, column] = qualified;
      const rank = this.sources.findIndex(s => s.exposed === corr);
      if (rank < 0) throw scopeError(new SqlError(`Qualifieur inconnu : ${corr}`, -206, '42703'));
      // corr.* n'est valable qu'en élément entier de la liste : ni alias, ni dans une expression, ni ailleurs
      if (column === '*') throw scopeError(new SqlError(`${corr}.* n'est pas valable ici`, -104, '42601'));
      if (this.using.get(column)?.includes(rank)) throw scopeError(new NotSupportedError(`Référence qualifiée ${corr}.${column} à une colonne de USING`));
      if (!this.sources[rank].columns.includes(column)) throw scopeError(new SqlError(`Colonne inconnue: ${corr}.${column}`, -206, '42703'));
      e.name = columnKey(rank, column);
      return;
    }
    if (aliases?.has(e.name)) return;
    if (this.using.has(e.name)) {
      const call = this.merged(e.name);
      for (const k of Object.keys(e)) delete (e as any)[k];
      Object.assign(e, call);
      return;
    }
    // Colonne nue : une seule source doit la posséder ; sinon registre ou alias de la liste, laissé tel quel (erreur plus loin si inconnu)
    const owners = this.sources.flatMap((s, rank) => s.columns.includes(e.name) ? [rank] : []);
    if (owners.length > 1) throw scopeError(new SqlError(`Colonne ambiguë: ${e.name}`, -203, '42702'));
    if (owners.length === 1) e.name = columnKey(owners[0], e.name);
  }

  // Liste du SELECT : * (avec USING : colonnes communes fusionnées d'abord, puis les autres) et corr.* développés, expressions résolues
  resolveItems(items: SelectItem[]): SelectItem[] {
    return items.flatMap((item): SelectItem[] => {
      if (item.kind === 'expr') { this.resolve(item.expr); return [item]; }
      if (item.kind === 'star') {
        if (this.using.size === 0) return [item];
        if (this.usingJoins > 1) throw scopeError(new NotSupportedError('SELECT * avec plusieurs jointures USING'));
        const common = [...this.using.keys()].map((c): SelectItem => ({ kind: 'expr', expr: this.merged(c), alias: c }));
        const others = this.sources.flatMap((s, rank) => s.columns.filter(c => !this.using.get(c)?.includes(rank)).map((c): SelectItem => ({ kind: 'expr', expr: columnRef(rank, c) })));
        return [...common, ...others];
      }
      const rank = this.sources.findIndex(s => s.exposed === item.qualifier);
      if (rank < 0) throw scopeError(new SqlError(`Qualifieur inconnu : ${item.qualifier}`, -206, '42703'));
      const columns = this.sources[rank].columns;
      if (columns.some(c => this.using.get(c)?.includes(rank))) throw scopeError(new NotSupportedError(`${item.qualifier}.* avec une colonne de USING`));
      return columns.map((c): SelectItem => ({ kind: 'expr', expr: columnRef(rank, c) }));
    });
  }
}
