// Arithmétique de dates, d'heures et d'horodatages (réf. Db2 for i SQL : datetime operands and durations, datetime arithmetic in SQL).
// Seuls + et - s'appliquent à une valeur date/heure ; l'autre opérande est une durée étiquetée (2 MONTHS), une durée numérique
// (aaaammjj, hhmmss, aaaammjjhhmmss.ffffff) ou, pour -, une valeur date/heure (résultat : une durée).
import { RpgDate, RpgTime, RpgTimestamp, addToDate, dateFromDayNumber, dayNumber, daysInMonth, isDateTime } from '../datetime';
import type { DateTimeValue } from '../datetime';
import { toDateTime } from './datetime-value';
import { SqlError } from './types';

export type DurationUnit = 'YEAR' | 'MONTH' | 'DAY' | 'HOUR' | 'MINUTE' | 'SECOND' | 'MICROSECOND';
const UNITS: DurationUnit[] = ['YEAR', 'MONTH', 'DAY', 'HOUR', 'MINUTE', 'SECOND', 'MICROSECOND'];

// YEAR, YEARS... (singulier et pluriel)
export const durationUnit = (word: string): DurationUnit | undefined => UNITS.find(u => u === word.toUpperCase() || `${u}S` === word.toUpperCase());

export class LabeledDuration {
  constructor(readonly unit: DurationUnit, readonly amount: number) {}
}

// Durée d'horodatage (résultat de ts1 - ts2) : texte « aaaammjjhhmmss.ffffff » (14 chiffres, point, 6 chiffres), précédé de - si négative
export class TimestampDuration {
  constructor(readonly negative: boolean, readonly years: number, readonly months: number, readonly days: number,
    readonly hours: number, readonly minutes: number, readonly seconds: number, readonly micros: number) {}
  toString(): string {
    const two = (n: number) => String(n).padStart(2, '0');
    return `${this.negative ? '-' : ''}${String(this.years).padStart(4, '0')}${two(this.months)}${two(this.days)}${two(this.hours)}${two(this.minutes)}${two(this.seconds)}.${String(this.micros).padStart(6, '0')}`;
  }
}

export const isTemporal = (v: unknown): boolean => isDateTime(v) || v instanceof LabeledDuration;

const forbidden = () => new SqlError('Opération invalide sur une date, une heure ou un horodatage', -182, '42816');
const overflow = () => new SqlError('Dépassement de capacité d\'une date', -183, '22008');
const ALLOWED: { [kind: string]: DurationUnit[] } = {
  date: ['YEAR', 'MONTH', 'DAY'], time: ['HOUR', 'MINUTE', 'SECOND'], timestamp: UNITS,
};
const SECONDS_PER: { [unit: string]: number } = { DAY: 86400, HOUR: 3600, MINUTE: 60, SECOND: 1, MICROSECOND: 1e-6 };
const secondsOfDay = (t: RpgTime) => t.hour * 3600 + t.minute * 60 + t.second;
const midnight = new RpgTime(0, 0, 0);
const asStamp = (v: DateTimeValue): RpgTimestamp => (v instanceof RpgTimestamp ? v : new RpgTimestamp(v as RpgDate, midnight, 0));

// valeur + amount unités (amount négatif : soustraction)
function addUnit(value: DateTimeValue, unit: DurationUnit, amount: number): DateTimeValue {
  if (!ALLOWED[value.kind].includes(unit)) throw forbidden();
  const whole = unit === 'SECOND' || unit === 'MICROSECOND' ? amount : Math.trunc(amount);
  if (value instanceof RpgDate) return addToDate(value, unit === 'YEAR' ? 'years' : unit === 'MONTH' ? 'months' : 'days', whole) ?? (() => { throw overflow(); })();
  if (value instanceof RpgTime) {
    const seconds = Math.round(secondsOfDay(value) + whole * SECONDS_PER[unit]);
    const wrapped = ((seconds % 86400) + 86400) % 86400;
    return new RpgTime(Math.floor(wrapped / 3600), Math.floor((wrapped % 3600) / 60), wrapped % 60);
  }
  if (unit === 'YEAR' || unit === 'MONTH' || unit === 'DAY') {
    const date = addToDate(value.date, unit === 'YEAR' ? 'years' : unit === 'MONTH' ? 'months' : 'days', whole);
    if (!date) throw overflow();
    return new RpgTimestamp(date, value.time, value.microseconds);
  }
  // Heures à microsecondes : décalage en microsecondes (BigInt : un décalage dépasse vite 2^53), report sur la date
  const perDay = 86_400_000_000n;
  const shift = BigInt(Math.round(whole * SECONDS_PER[unit] * 1e6));
  let total = BigInt(secondsOfDay(value.time)) * 1_000_000n + BigInt(value.microseconds) + shift;
  let days = total / perDay;
  total %= perDay;
  if (total < 0n) { total += perDay; days -= 1n; }
  const date = dateFromDayNumber(dayNumber(value.date) + Number(days));
  if (!date) throw overflow();
  const s = Number(total / 1_000_000n);
  return new RpgTimestamp(date, new RpgTime(Math.floor(s / 3600), Math.floor((s % 3600) / 60), s % 60), Number(total % 1_000_000n));
}

// Durée numérique → parties (aaaammjj pour une date, hhmmss pour une heure, aaaammjjhhmmss.ffffff pour un horodatage)
function partsOf(kind: string, n: number): [DurationUnit, number][] {
  const whole = Math.floor(Math.abs(n));
  const at = (div: number, mod?: number) => (mod ? Math.floor(whole / div) % mod : Math.floor(whole / div));
  if (kind === 'date') return [['YEAR', at(10000)], ['MONTH', at(100, 100)], ['DAY', whole % 100]];
  if (kind === 'time') return [['HOUR', at(10000)], ['MINUTE', at(100, 100)], ['SECOND', whole % 100]];
  return [['YEAR', at(1e10)], ['MONTH', at(1e8, 100)], ['DAY', at(1e6, 100)], ['HOUR', at(1e4, 100)], ['MINUTE', at(100, 100)], ['SECOND', whole % 100],
    ['MICROSECOND', Math.round((Math.abs(n) - whole) * 1e6)]];
}

function shiftBy(value: DateTimeValue, duration: LabeledDuration | number, sign: 1 | -1): DateTimeValue {
  if (duration instanceof LabeledDuration) return addUnit(value, duration.unit, sign * duration.amount);
  const direction = (duration < 0 ? -sign : sign) as 1 | -1;
  const parts = partsOf(value.kind, duration);
  // Une soustraction de date retranche les jours, puis les mois, puis les années ; les autres cas vont dans l'ordre aaaa, mm, jj, hh...
  if (direction === -1 && value.kind === 'date') parts.reverse();
  return parts.reduce((acc, [unit, amount]) => addUnit(acc, unit, direction * amount), value);
}

// Différence de deux dates (numériques, pas forcément valides : le jour du 2e peut avoir reçu une retenue) : aaaa, mm, jj
function dateDifference(y1: number, m1: number, d1: number, y2: number, m2: number, d2: number): [number, number, number] {
  let day = d1 - d2;
  if (d2 > d1) {
    day = daysInMonth(y2, m2) + d1 - d2;
    m2++;
  }
  let month = m1 - m2;
  if (m2 > m1) {
    month = 12 + m1 - m2;
    y2++;
  }
  return [y1 - y2, month, day];
}

function compareValues(a: DateTimeValue, b: DateTimeValue): number {
  const key = (v: DateTimeValue) => (v instanceof RpgTime ? [secondsOfDay(v)] : v instanceof RpgDate ? [dayNumber(v)] : [dayNumber(v.date), secondsOfDay(v.time), v.microseconds]);
  const ka = key(a);
  const kb = key(b);
  return ka.reduce((acc, x, i) => acc || x - kb[i], 0);
}

// a - b : durée de date ou d'heure (nombre) ; durée d'horodatage (TimestampDuration)
function difference(a: DateTimeValue | string, b: DateTimeValue | string): number | TimestampDuration {
  const kindOf = (v: DateTimeValue | string, other: DateTimeValue | string) => (isDateTime(v) ? v.kind : (other as DateTimeValue).kind);
  const ka = kindOf(a, b);
  const kb = kindOf(b, a);
  const kind = ka === kb ? ka : ka === 'time' || kb === 'time' ? undefined : 'timestamp';
  if (!kind) throw forbidden();
  const x = toDateTime(kind, a);
  const y = toDateTime(kind, b);
  const negative = compareValues(x, y) < 0;
  const [big, small] = negative ? [y, x] : [x, y];
  if (kind === 'date') {
    const p = big as RpgDate;
    const q = small as RpgDate;
    const [yy, mm, dd] = dateDifference(p.year, p.month, p.day, q.year, q.month, q.day);
    return (negative ? -1 : 1) * (yy * 10000 + mm * 100 + dd);
  }
  if (kind === 'time') {
    const t = timeDifference(big as RpgTime, small as RpgTime, 0, 0);
    return (negative ? -1 : 1) * (t.hours * 10000 + t.minutes * 100 + t.seconds);
  }
  const p = big as RpgTimestamp;
  const q = small as RpgTimestamp;
  const t = timeDifference(p.time, q.time, p.microseconds, q.microseconds);
  const [yy, mm, dd] = dateDifference(p.date.year, p.date.month, p.date.day, q.date.year, q.date.month, q.date.day + t.carryDay);
  return new TimestampDuration(negative, yy, mm, dd, t.hours, t.minutes, t.seconds, t.micros);
}

// Différence d'heures (t1 >= t2) avec retenues secondes → minutes → heures → jour
function timeDifference(t1: RpgTime, t2: RpgTime, us1: number, us2: number) {
  const micro1 = t1.second * 1e6 + us1;
  const micro2 = t2.second * 1e6 + us2;
  let minute2 = t2.minute;
  let micros = micro1 - micro2;
  if (micro2 > micro1) { micros += 60e6; minute2++; }
  let minutes = t1.minute - minute2;
  let hour2 = t2.hour;
  if (minute2 > t1.minute) { minutes += 60; hour2++; }
  const carryDay = hour2 > t1.hour ? 1 : 0;
  const hours = t1.hour - hour2 + 24 * carryDay;
  return { hours, minutes, seconds: Math.floor(micros / 1e6), micros: micros % 1e6, carryDay };
}

// Opérateur + ou - dont un opérande est une date/heure ou une durée étiquetée ; NULL en opérande : NULL
export function temporalArithmetic(op: string, left: unknown, right: unknown): DateTimeValue | number | TimestampDuration | null {
  if (op !== '+' && op !== '-') throw forbidden();
  if (left === null || right === null || left === undefined || right === undefined) return null;
  const duration = (v: unknown): v is LabeledDuration | number => v instanceof LabeledDuration || typeof v === 'number';
  if (isDateTime(left) && duration(right)) return shiftBy(left, right, op === '+' ? 1 : -1);
  if (op === '+' && isDateTime(right) && duration(left)) return shiftBy(right, left, 1);
  if (op === '-' && ((isDateTime(left) && (isDateTime(right) || typeof right === 'string')) || (typeof left === 'string' && isDateTime(right)))) {
    return difference(left as DateTimeValue | string, right as DateTimeValue | string);
  }
  throw forbidden();
}
