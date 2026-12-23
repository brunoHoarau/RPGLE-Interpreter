// Exécution d'un SELECT depuis son arbre : tables dérivées matérialisées, puis table seule (select-run.ts) ou jointure (select-join.ts).
// undefined : construction hors périmètre, le chemin texte (select.ts) décide du résultat ou du refus.
import type { TableDefinition } from '../context';
import { materializeDerivedTree } from './select-derived';
import type { Parse } from './select-derived';
import { planJoinSelect } from './select-join';
import type { OuterBinding } from './select-outer';
import { planSimpleSelect } from './select-run';
import type { SelectPlan } from './select';
import type { HostVariables } from './types';

export type { Parse };

export function planTreeSelect(tables: { [name: string]: TableDefinition }, parse: Parse, hostVars: HostVariables, distinct: boolean, outer?: OuterBinding): SelectPlan | undefined {
  const derived = materializeDerivedTree(tables, parse, hostVars);
  return planSimpleSelect(derived.tables, derived.parse, hostVars, distinct, outer) ?? planJoinSelect(derived.tables, derived.parse, hostVars, distinct, outer);
}
