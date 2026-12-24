// Fonctions d'agrégat de DB2 for i : COUNT, SUM, AVG, MIN, MAX sur une colonne ou une expression (spécification Aggregate, calcul aggregateRow).
// Sans GROUP BY, la liste ne contient que des agrégats et le résultat est toujours UNE ligne, même sur un ensemble vide :
// COUNT vaut 0 ; SUM, AVG, MIN et MAX valent NULL (donc -305 dans SELECT INTO sans variable indicatrice).
import { isDateTimeType } from '../datetime';
import { toDateTime } from './datetime-value';
import type { TableDefinition } from '../context';
import { NotSupportedError } from '../errors';
import { parseFieldType } from '../files';
import { evaluateExpression } from './evaluate';
import { annotateLengths } from './length';
import { childrenOf } from './expression';
import type { SqlExpr } from './expression';
import { compareValues } from './order';
import { columnNames } from './support';
import { SqlError } from './types';
import type { HostVariables } from './types';

export interface Aggregate { fn: 'COUNT' | 'SUM' | 'AVG' | 'MIN' | 'MAX'; arg: string; text: string; distinct?: boolean; expr?: SqlExpr; label?: string }   // label : argument écrit, pour les messages

const columnsOf = (e: SqlExpr): string[] => e.kind === 'column' ? [e.name] : childrenOf(e).flatMap(columnsOf);

const valueOf = (row: any, column: string): any => {
  const key = column in row ? column : Object.keys(row).find(k => k.toUpperCase() === column);
  return key === undefined ? undefined : row[key];
};
const isNull = (v: any) => v === null || v === undefined;

// Type déclaré de la colonne (schema de tables.json), undefined si la table n'en déclare pas
const declaredType = (table: TableDefinition, column: string) => {
  const declared = table.columns.find(c => c.name.toUpperCase() === column);
  return declared ? parseFieldType(declared.type) : undefined;
};

// Somme exacte : les nombres sont ramenés à des entiers à l'échelle commune, puis additionnés (pas de virgule flottante)
function scaledSum(values: number[]): { total: bigint; scale: number } {
  const text = (v: number) => {
    const s = String(Math.abs(v));
    if (/e/i.test(s)) throw new NotSupportedError(`Valeur ${v} en notation exponentielle dans un agrégat`);
    return s;
  };
  const scale = Math.max(0, ...values.map(v => (text(v).split('.')[1] ?? '').length));
  const total = values.reduce((sum, v) => {
    const [whole, fraction = ''] = text(v).split('.');
    const scaled = BigInt(whole + fraction.padEnd(scale, '0'));
    return v < 0 ? sum - scaled : sum + scaled;
  }, 0n);
  return { total, scale };
}
const exactSum = (values: number[]): number => {
  const { total, scale } = scaledSum(values);
  return Number(total) / 10 ** scale;
};

// Valeurs distinctes : les blancs de fin d'un texte sont ignorés, comme pour une comparaison
const distinctValues = (values: any[]): any[] => {
  const seen = new Set<string>();
  return values.filter(v => { const k = typeof v === 'string' ? 's' + v.replace(/ +$/, '') : typeof v + String(v); return seen.has(k) ? false : (seen.add(k), true); });
};

export function aggregateRow(table: TableDefinition, rows: any[], specs: Aggregate[], hostVars: HostVariables = new Map()): { [text: string]: any } {
  const known = columnNames(table);
  const result: { [text: string]: any } = {};
  for (const { fn, arg, text, distinct, expr, label } of specs) {
    if (arg === '*') { result[text] = rows.length; continue; }
    const unknown = (expr ? columnsOf(expr) : [arg]).find(c => known.size > 0 && !known.has(c));
    if (unknown !== undefined) throw new SqlError(`Colonne inconnue: ${unknown}`, -206, '42703');
    if (expr) annotateLengths(expr, table, hostVars);
    let values = rows.map(row => expr ? evaluateExpression(expr, row, hostVars) : valueOf(row, arg)).filter(v => !isNull(v));
    if (distinct) values = distinctValues(values);
    if (fn === 'COUNT') { result[text] = values.length; continue; }
    const type = expr ? undefined : declaredType(table, arg);
    const numeric = type ? ['int', 'uns', 'packed', 'zoned'].includes(type.typeName) : values.every(v => typeof v === 'number');
    if ((fn === 'SUM' || fn === 'AVG') && !numeric) throw new SqlError(`${fn}(${label ?? arg}) : argument non numérique`, -402, '42819');
    if (values.length === 0) { result[text] = null; continue; }
    if (fn === 'SUM') result[text] = exactSum(values.map(Number));
    else if (fn === 'AVG') result[text] = average(arg, type, values.map(Number));
    else {
      const sorted = [...values].sort(numeric ? (a, b) => Number(a) - Number(b) : compareValues);
      const best = fn === 'MIN' ? sorted[0] : sorted[sorted.length - 1];
      // MIN / MAX d'une colonne DATE, TIME ou TIMESTAMP : valeur date/heure (utilisable dans une expression)
      result[text] = type && isDateTimeType(type.typeName) && typeof best === 'string' ? toDateTime(type.typeName, best) : best;
    }
  }
  return result;
}

// AVG selon le type de la colonne (Db2 for i, DECRESULT par défaut : 31 chiffres) :
// - entier : résultat entier, quotient tronqué vers zéro ;
// - DECIMAL(p,s) : échelle min(ms, mp-p+s) avec ms = 31 et mp = 63 si p > 31, sinon 31 (« Decimal arithmetic in SQL », IBM i 7.4) ;
//   quotient tronqué à cette échelle (la variable cible tronque à son tour).
// Flottant et colonne sans type déclaré : refus explicite
function average(column: string, type: ReturnType<typeof declaredType>, values: number[]): number {
  if (!type) throw new NotSupportedError(`AVG(${column}) : le type de la colonne n'est pas déclaré (schema de context/tables.json) : DB2 for i tronque la moyenne d'un entier, pas celle d'un décimal`);
  if (['int', 'uns'].includes(type.typeName)) return Number(BigInt(exactSum(values)) / BigInt(values.length));
  if (!['packed', 'zoned'].includes(type.typeName)) throw new NotSupportedError(`AVG(${column}) sur ${type.typeName.toUpperCase()} : échelle du résultat DB2 for i non vérifiée`);
  const p = type.length ?? 0;
  const resultScale = Math.min(31, (p > 31 ? 63 : 31) - p + (type.decimals ?? 0));
  const { total, scale } = scaledSum(values);
  const quotient = (total * 10n ** BigInt(Math.max(resultScale, scale))) / (10n ** BigInt(scale) * BigInt(values.length));
  const digits = String(quotient < 0n ? -quotient : quotient).padStart(Math.max(resultScale, scale) + 1, '0');
  const cut = digits.length - Math.max(resultScale, scale);
  const kept = digits.slice(0, cut + resultScale);
  return Number(`${quotient < 0n ? '-' : ''}${kept.slice(0, cut)}.${kept.slice(cut) || '0'}`);
}
