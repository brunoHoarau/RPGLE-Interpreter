// SELECT : ORDER BY (clés, tri stable). Texte comparé dans l'ordre EBCDIC (tri *HEX de DB2 for i, comme les clés
// de fichiers natifs) ; NULL considéré plus grand que toute valeur (dernier en ordre croissant).
import { isDateTime } from '../datetime';
import { compareDateTimes } from './datetime-value';
import { ebcdicKey } from '../files/ebcdic';
import type { SqlExpr } from './expression';

// Une expression de tri devient une clé cachée (column) que l'appelant calcule avant le tri
export interface OrderKey { column: string; descending: boolean; expr?: SqlExpr }

const valueOf = (row: any, column: string): any => {
  const key = column in row ? column : Object.keys(row).find(k => k.toUpperCase() === column);
  return key === undefined ? undefined : row[key];
};

export const compareValues = (a: any, b: any): number => {
  if (isDateTime(a) || isDateTime(b)) return compareDateTimes(a, b);
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  if (typeof a === 'number' || typeof b === 'number') {
    const [x, y] = [Number(a), Number(b)];
    if (Number.isFinite(x) && Number.isFinite(y)) return x - y;
  }
  const [x, y] = [ebcdicKey(String(a)), ebcdicKey(String(b))];
  return x < y ? -1 : x > y ? 1 : 0;
};

// Tri stable : à clés égales, l'ordre de la table est conservé
export function sortRows(rows: any[], keys: OrderKey[]): any[] {
  const isNull = (v: any) => v === null || v === undefined;
  return rows.map((row, index) => ({ row, index })).sort((x, y) => {
    for (const { column, descending } of keys) {
      const [a, b] = [valueOf(x.row, column), valueOf(y.row, column)];
      const order = isNull(a) || isNull(b) ? (isNull(a) ? (isNull(b) ? 0 : 1) : -1) : compareValues(a, b);
      if (order !== 0) return descending ? -order : order;
    }
    return x.index - y.index;
  }).map(entry => entry.row);
}
