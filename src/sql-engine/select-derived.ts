// Tables dérivées « FROM (SELECT ...) corr [(col, ...)] » sur l'arbre : le SELECT intérieur est exécuté (par planSelect, donc par le chemin de l'arbre
// quand il le couvre) à l'analyse du SELECT, son résultat devient une table temporaire, et le nœud « dérivée » est remplacé dans l'arbre par une
// référence à cette table sous le nom de corrélation. Jointures, alias et colonnes qualifiées fonctionnent ensuite comme pour une table ordinaire.
import type { TableDefinition } from '../context';
import type { FromItem, SelectStmt } from './select-ast';
import { AnyColumn } from './select-run';
import { planSelect, selectedColumns } from './select';
import type { SelectPlan } from './select';
import type { HostVariables } from './types';
import { SqlError } from './types';

type Tables = { [name: string]: TableDefinition };
type Derived = Extract<FromItem, { kind: 'derived' }>;
export type Parse = (known: Set<string> | null) => SelectStmt;

// Résultat d'un SELECT en table temporaire (colonnes renommées par `names` s'il y en a : SQLCOD -158 si leur nombre diffère)
export function resultTable(plan: SelectPlan, names: string[] | undefined, what: string): TableDefinition {
  const columns = selectedColumns(plan);
  const outputs = names ?? columns;
  if (outputs.length !== columns.length) throw new SqlError(`Nombre de noms de colonnes différent de celui ${what}`, -158, '42811');
  return {
    columns: outputs.map(column => ({ name: column, type: 'AUTO' })),
    data: plan.rows.map(row => Object.fromEntries(outputs.map((column, k) => {
      const key = Object.keys(row).find(c => c.toUpperCase() === columns[k].toUpperCase());
      return [column, key === undefined ? null : row[key]];
    }))),
  } as TableDefinition;
}

const derivedOf = (from: FromItem): Derived[] => from.kind === 'derived' ? [from] : from.kind === 'join' ? [...derivedOf(from.left), ...derivedOf(from.right)] : [];

const replaceDerived = (from: FromItem, next: () => string): FromItem =>
  from.kind === 'derived' ? { kind: 'table', name: next(), alias: from.alias }
    : from.kind === 'join' ? { ...from, left: replaceDerived(from.left, next), right: replaceDerived(from.right, next) } : from;

// Tables ajoutées et analyseur dont le FROM les référence ; inchangés s'il n'y a aucune table dérivée
export function materializeDerivedTree(tables: Tables, parse: Parse, hostVars: HostVariables): { tables: Tables; parse: Parse } {
  const nodes = derivedOf(parse(new AnyColumn()).from);
  if (nodes.length === 0) return { tables, parse };
  const all: Tables = { ...tables };
  // Nom hors de portée du SQL (« # » : jamais un nom de table écrit)
  const names = nodes.map((node, rank) => {
    const name = `#DERIVED${rank}`;
    all[name] = resultTable(planSelect(tables, node.sql, hostVars), node.columns, 'de la table dérivée');
    return name;
  });
  return {
    tables: all,
    parse: known => {
      const stmt = parse(known);
      let rank = 0;
      stmt.from = replaceDerived(stmt.from, () => names[rank++]);
      return stmt;
    },
  };
}
