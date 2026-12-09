// Fonctions d'agrégat de DB2 for i sans GROUP BY : COUNT, SUM, AVG, MIN, MAX sur une colonne.
// Sans GROUP BY, la liste ne contient que des agrégats et le résultat est toujours UNE ligne, même sur un ensemble vide :
// COUNT vaut 0 ; SUM, AVG, MIN et MAX valent NULL (donc -305 dans SELECT INTO sans variable indicatrice).
import type { TableDefinition } from '../context';
import { NotSupportedError } from '../errors';
import { parseFieldType } from '../files';
import { compareValues } from './order';
import { columnNames } from './support';
import { SqlError } from './types';

export interface Aggregate { fn: 'COUNT' | 'SUM' | 'AVG' | 'MIN' | 'MAX'; arg: string; text: string }

const AGGREGATE = /^(COUNT|SUM|AVG|MIN|MAX)\s*\(\s*(\*|\w+)\s*\)$/i;

// Élément de liste de SELECT -> agrégat (texte normalisé FN(ARG)), undefined si ce n'est pas un agrégat
export function parseAggregate(item: string): Aggregate | undefined {
  const m = AGGREGATE.exec(item.trim());
  if (!m) return undefined;
  const fn = m[1].toUpperCase() as Aggregate['fn'];
  const arg = m[2].toUpperCase();
  if (arg === '*' && fn !== 'COUNT') throw new SqlError(`${fn}(*) : seul COUNT accepte *`, -104, '42601');
  return { fn, arg, text: `${fn}(${arg})` };
}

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

export function aggregateRow(table: TableDefinition, rows: any[], specs: Aggregate[]): { [text: string]: any } {
  const known = columnNames(table);
  const result: { [text: string]: any } = {};
  for (const { fn, arg, text } of specs) {
    if (arg === '*') { result[text] = rows.length; continue; }
    if (known.size > 0 && !known.has(arg)) throw new SqlError(`Colonne inconnue: ${arg}`, -206, '42703');
    const values = rows.map(row => valueOf(row, arg)).filter(v => !isNull(v));
    if (fn === 'COUNT') { result[text] = values.length; continue; }
    const type = declaredType(table, arg);
    const numeric = type ? ['int', 'uns', 'packed', 'zoned'].includes(type.typeName) : values.every(v => typeof v === 'number');
    if ((fn === 'SUM' || fn === 'AVG') && !numeric) throw new SqlError(`${fn}(${arg}) : argument non numérique`, -402, '42819');
    if (values.length === 0) { result[text] = null; continue; }
    if (fn === 'SUM') result[text] = exactSum(values.map(Number));
    else if (fn === 'AVG') result[text] = average(arg, type, values.map(Number));
    else {
      const sorted = [...values].sort(numeric ? (a, b) => Number(a) - Number(b) : compareValues);
      result[text] = fn === 'MIN' ? sorted[0] : sorted[sorted.length - 1];
    }
  }
  return result;
}

// AVG selon le type de la colonne (Db2 for i, DECRESULT par défaut : 31 chiffres) :
// - entier : résultat entier, quotient tronqué vers zéro ;
// - DECIMAL(p,s) avec p <= 31 : DECIMAL(31, 31-p+s), quotient tronqué à cette échelle (la variable cible tronque à son tour).
// Flottant, DECIMAL de plus de 31 chiffres (précision 63) et colonne sans type déclaré : refus explicite
function average(column: string, type: ReturnType<typeof declaredType>, values: number[]): number {
  if (!type) throw new NotSupportedError(`AVG(${column}) : le type de la colonne n'est pas déclaré (schema de context/tables.json) : DB2 for i tronque la moyenne d'un entier, pas celle d'un décimal`);
  if (['int', 'uns'].includes(type.typeName)) return Number(BigInt(exactSum(values)) / BigInt(values.length));
  if (!['packed', 'zoned'].includes(type.typeName)) throw new NotSupportedError(`AVG(${column}) sur ${type.typeName.toUpperCase()} : échelle du résultat DB2 for i non vérifiée`);
  const p = type.length ?? 0;
  if (p > 31) throw new NotSupportedError(`AVG(${column}) sur un décimal de ${p} chiffres : précision 63 du résultat DB2 for i non vérifiée`);
  const resultScale = 31 - p + (type.decimals ?? 0);
  const { total, scale } = scaledSum(values);
  const quotient = (total * 10n ** BigInt(Math.max(resultScale, scale))) / (10n ** BigInt(scale) * BigInt(values.length));
  const digits = String(quotient < 0n ? -quotient : quotient).padStart(Math.max(resultScale, scale) + 1, '0');
  const cut = digits.length - Math.max(resultScale, scale);
  const kept = digits.slice(0, cut + resultScale);
  return Number(`${quotient < 0n ? '-' : ''}${kept.slice(0, cut)}.${kept.slice(cut) || '0'}`);
}
