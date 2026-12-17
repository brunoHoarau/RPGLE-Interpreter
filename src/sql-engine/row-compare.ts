// Prédicats sur valeurs de ligne : (a, b) op (x, y) et (a, b) [NOT] IN (...). Logique ternaire de Db2 for i.
import { SqlError } from './types';
import { compare } from './compare';
import type { SqlValue } from './evaluate';

const isNull = (v: SqlValue | undefined): boolean => v === null || v === undefined;

export function sameSize(left: unknown[], right: unknown[]): void {
  if (left.length !== right.length) throw new SqlError('Les deux lignes comparées n\'ont pas le même nombre de colonnes', -104, '42601');
}

// = : faux dès qu'une paire diffère, inconnu s'il reste un NULL ; <> en est la négation ternaire ;
// < <= > >= : lexicographique, la première paire différente décide, un NULL rencontré avant rend le résultat inconnu
export function compareRows(op: string, left: SqlValue[], right: SqlValue[]): SqlValue {
  sameSize(left, right);
  if (op === '=' || op === '<>' || op === '!=') {
    const result = equalRows(left, right);
    return result === null ? null : op === '=' ? result : !result;
  }
  for (let i = 0; i < left.length; i++) {
    if (isNull(left[i]) || isNull(right[i])) return null;
    if (compare(left[i], '=', right[i])) continue;
    return compare(left[i], op.replace('=', ''), right[i]);
  }
  return op.includes('=');
}

function equalRows(left: SqlValue[], right: SqlValue[]): boolean | null {
  let unknown = false;
  for (let i = 0; i < left.length; i++) {
    if (isNull(left[i]) || isNull(right[i])) unknown = true;
    else if (!compare(left[i], '=', right[i])) return false;
  }
  return unknown ? null : true;
}

// (a, b) IN (lignes) : « = ANY » ; vide : faux ; NOT IN en est la négation ternaire
export function rowIn(left: SqlValue[], rows: SqlValue[][], negated: boolean): SqlValue {
  let unknown = false;
  for (const row of rows) {
    const eq = equalRows(left, (sameSize(left, row), row));
    if (eq) return !negated;
    if (eq === null) unknown = true;
  }
  return unknown ? null : negated;
}
