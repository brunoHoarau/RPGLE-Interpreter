// Cibles d'un INTO (SELECT INTO, FETCH INTO) : :variable [[INDICATOR] :indicateur] et affectation d'une ligne.
import { NotSupportedError } from '../errors';
import { SqlError } from './types';
import type { HostVariables } from './types';
import { HOST_NAME, splitTopLevel } from './text';

export interface IntoTarget { name: string; indicator?: string }

export function parseIntoTargets(text: string): IntoTarget[] {
  return splitTopLevel(text, ',').map(raw => {
    const target = raw.trim();
    const m = /^:(\S+)(?:\s+(?:INDICATOR\s+)?:(\S+))?$/i.exec(target);
    if (!m || !HOST_NAME.test(m[1]) || (m[2] !== undefined && !HOST_NAME.test(m[2]))) throw new NotSupportedError(`INTO '${target}'`);
    return { name: m[1].toLowerCase(), indicator: m[2]?.toLowerCase() };
  });
}

// Valide toute la ligne (NULL sans indicateur : -305) avant d'affecter quoi que ce soit.
// Une valeur NULL met l'indicateur à -1 et laisse la variable hôte inchangée.
export function assignRow(targets: IntoTarget[], columns: string[], values: any[], hostVars: HostVariables): void {
  const missing = values.findIndex((v, i) => (v === null || v === undefined) && targets[i].indicator === undefined);
  if (missing >= 0) throw new SqlError(`Valeur NULL de ${columns[missing]} sans variable indicatrice`, -305, '22002');
  targets.forEach((target, i) => {
    const isNull = values[i] === null || values[i] === undefined;
    if (!isNull) hostVars.set(target.name, values[i]);
    if (target.indicator !== undefined) hostVars.set(target.indicator, isNull ? -1 : 0);
  });
}
