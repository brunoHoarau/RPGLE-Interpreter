// SELECT : ORDER BY et FETCH FIRST n ROWS ONLY. Texte comparé dans l'ordre EBCDIC (tri *HEX de DB2 for i, comme les clés
// de fichiers natifs) ; NULL considéré plus grand que toute valeur (dernier en ordre croissant).
import { isDateTime } from '../datetime';
import { compareDateTimes } from './datetime-value';
import { NotSupportedError } from '../errors';
import { ebcdicKey } from '../files/ebcdic';
import { parseExpression } from './expression';
import type { SqlExpr } from './expression';
import { splitTopLevel } from './text';
import { SqlError } from './types';

export interface OrderKey { column: string; descending: boolean; expr?: SqlExpr }

// "terme [ASC|DESC] {, ...}" : nom de colonne, numéro de colonne de la liste du SELECT, ou expression scalaire.
// Une expression devient une clé cachée (column) que l'appelant calcule avant le tri.
export function parseOrderBy(text: string, selected: string[], known: Set<string>): OrderKey[] {
  return splitTopLevel(text, ',').map((part, index) => {
    if (/NULLS\s+(FIRST|LAST)\s*$/i.test(part)) throw new NotSupportedError(`ORDER BY '${part.trim()}' (NULLS FIRST / NULLS LAST)`);
    const m = /^(.*?)(?:\s+(ASC|DESC))?$/is.exec(part.trim())!;
    const descending = m[2]?.toUpperCase() === 'DESC';
    if (!/^\w+$/.test(m[1])) return { column: `ORDER#${index}`, descending, expr: parseExpression(m[1], known) };
    if (/^\d+$/.test(m[1])) {
      const column = selected[Number(m[1]) - 1];
      if (column === undefined) throw new SqlError(`ORDER BY ${m[1]} : numéro de colonne hors de la liste du SELECT`, -125, '42805');
      return { column, descending };
    }
    const column = m[1].toUpperCase();
    if (known.size > 0 && !known.has(column)) throw new SqlError(`Colonne inconnue: ${column}`, -206, '42703');
    return { column, descending };
  });
}

// FETCH FIRST {n} ROW[S] ONLY -> n (1 sans nombre)
export function parseFetchFirst(text: string): number {
  const m = /^FETCH\s+FIRST(?:\s+(\d+))?\s+ROWS?\s+ONLY$/i.exec(text.trim());
  if (!m) throw new NotSupportedError(`Clause '${text.trim()}'`);
  const n = m[1] === undefined ? 1 : Number(m[1]);
  if (n < 1) throw new NotSupportedError(`FETCH FIRST ${n} ROWS ONLY`);
  return n;
}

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
