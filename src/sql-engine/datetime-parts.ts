// Extraction et calendrier : YEAR, MONTH, DAY, HOUR..., DAYNAME, WEEK, LAST_DAY, NEXT_DAY, DAYS, JULIAN_DAY, EXTRACT (réf. Db2 for i SQL).
// Les arguments numériques (durées) ne sont pas supportés.
import { NotSupportedError } from '../errors';
import { RpgDate, RpgTimestamp, dateFromDayNumber, dayNumber, isLeapYear } from '../datetime';
import type { DateTimeValue } from '../datetime';
import type { CallExpr, SqlExpr } from './expression';
import { TimestampDuration } from './datetime-arithmetic';
import { toDateTime } from './datetime-value';
import { SqlError } from './types';

export const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DATE_PARTS = new Set(['YEAR', 'MONTH', 'DAY', 'DAYOFMONTH', 'DAYNAME', 'MONTHNAME', 'DAYOFWEEK', 'DAYOFWEEK_ISO', 'DAYOFYEAR', 'WEEK', 'WEEK_ISO', 'QUARTER', 'DAYS', 'JULIAN_DAY']);
const TIME_PARTS = new Set(['HOUR', 'MINUTE', 'SECOND', 'MICROSECOND', 'MIDNIGHT_SECONDS']);
export const PART_FUNCTIONS = new Set([...DATE_PARTS, ...TIME_PARTS, 'LAST_DAY', 'NEXT_DAY', 'EXTRACT']);

export const dayOfWeek = (d: RpgDate) => dayNumber(d) % 7;   // 0001-01-01 (numéro 1) est un lundi : 1 → lundi, 0 → dimanche
export const dayOfYear = (d: RpgDate) => dayNumber(d) - dayNumber(new RpgDate(d.year, 1, 1)) + 1;

// Semaine ISO : la semaine du jeudi ; l'année ISO est celle de ce jeudi
export function isoWeek(d: RpgDate): number {
  const monday = dayNumber(d) - ((dayOfWeek(d) + 6) % 7);
  const thursday = dateFromDayNumber(monday + 3)!;
  return Math.floor((dayOfYear(thursday) - 1) / 7) + 1;
}

// Année ISO : celle du jeudi de la semaine
export const isoYear = (d: RpgDate): number => dateFromDayNumber(dayNumber(d) - ((dayOfWeek(d) + 6) % 7) + 3)!.year;

// Semaine du dimanche, le 1er janvier est toujours en semaine 1
export const sundayWeek = (d: RpgDate) => Math.floor((dayOfYear(d) - 1 + dayOfWeek(new RpgDate(d.year, 1, 1))) / 7) + 1;

function datePart(name: string, d: RpgDate): number | string {
  switch (name) {
    case 'YEAR': return d.year;
    case 'MONTH': return d.month;
    case 'DAY': case 'DAYOFMONTH': return d.day;
    case 'DAYNAME': return DAYS[dayOfWeek(d)];
    case 'MONTHNAME': return MONTHS[d.month - 1];
    case 'DAYOFWEEK': return dayOfWeek(d) + 1;
    case 'DAYOFWEEK_ISO': return (dayOfWeek(d) + 6) % 7 + 1;
    case 'DAYOFYEAR': return dayOfYear(d);
    case 'WEEK': return sundayWeek(d);
    case 'WEEK_ISO': return isoWeek(d);
    case 'QUARTER': return Math.ceil(d.month / 3);
    case 'DAYS': return dayNumber(d);
    default: return dayNumber(d) + 1721425;   // JULIAN_DAY : 0001-01-01 = jour julien 1721426
  }
}

const timeOf = (v: DateTimeValue) => (v instanceof RpgDate ? { hour: 0, minute: 0, second: 0 } : v instanceof RpgTimestamp ? v.time : v);
const micro = (v: DateTimeValue) => (v instanceof RpgTimestamp ? v.microseconds : 0);

function timePart(name: string, value: DateTimeValue): number {
  const t = timeOf(value);
  switch (name) {
    case 'HOUR': return t.hour;
    case 'MINUTE': return t.minute;
    case 'SECOND': return t.second;
    case 'MICROSECOND': return micro(value);
    default: return t.hour * 3600 + t.minute * 60 + t.second;
  }
}

// EXTRACT(unité FROM valeur)
function extract(unit: string, raw: unknown): number {
  const u = unit.replace(/S$/, '');
  if (['HOUR', 'MINUTE', 'SECOND', 'MILLISECOND', 'MICROSECOND'].includes(u)) {
    const value = typeof raw === 'string' && /^\d{2}[.:]\d{2}[.:]\d{2}$/.test(raw.trim()) ? toDateTime('time', raw) : typeof raw === 'string' ? toDateTime('timestamp', raw) : (raw as DateTimeValue);
    const t = timeOf(value);
    const seconds = t.second + micro(value) / 1e6;
    return u === 'HOUR' ? t.hour : u === 'MINUTE' ? t.minute : u === 'SECOND' ? seconds : u === 'MILLISECOND' ? Math.round(seconds * 1e9) / 1e6 : t.second * 1e6 + micro(value);
  }
  const date = toDateTime('date', raw) as RpgDate;
  const stamp = typeof raw === 'object' && raw instanceof RpgTimestamp ? raw : undefined;
  switch (u) {
    case 'YEAR': return date.year;
    case 'QUARTER': return datePart('QUARTER', date) as number;
    case 'MONTH': return date.month;
    case 'DAY': return date.day;
    case 'WEEK': return isoWeek(date);
    case 'DOW': return dayOfWeek(date) + 1;
    case 'DOY': return dayOfYear(date);
    case 'DECADE': return Math.floor(date.year / 10);
    case 'CENTURY': return Math.floor(date.year / 100);
    case 'MILLENNIUM': return Math.floor(date.year / 1000);
    case 'EPOCH': return (dayNumber(date) - 719163) * 86400 + (stamp ? stamp.time.hour * 3600 + stamp.time.minute * 60 + stamp.time.second : 0);   // 719163 = numéro de 1970-01-01
    default: throw new NotSupportedError(`EXTRACT(${unit} FROM …)`);
  }
}

// YEAR(durée de date aaaammjj), HOUR(durée d'heure hhmmss)... et durées d'horodatage ; le signe de la durée est conservé
function durationPart(name: string, duration: number | TimestampDuration): number {
  if (duration instanceof TimestampDuration) {
    const parts: { [fn: string]: number } = { YEAR: duration.years, MONTH: duration.months, DAY: duration.days, DAYOFMONTH: duration.days,
      HOUR: duration.hours, MINUTE: duration.minutes, SECOND: duration.seconds, MICROSECOND: duration.micros };
    if (!(name in parts)) throw new NotSupportedError(`${name} d'une durée d'horodatage`);
    return (duration.negative ? -1 : 1) * parts[name] || 0;
  }
  const n = Math.floor(Math.abs(duration));
  const parts: { [fn: string]: number } = { YEAR: Math.floor(n / 10000), MONTH: Math.floor(n / 100) % 100, DAY: n % 100, DAYOFMONTH: n % 100,
    HOUR: Math.floor(n / 10000), MINUTE: Math.floor(n / 100) % 100, SECOND: n % 100 };
  if (!(name in parts)) throw new NotSupportedError(`${name} d'un nombre (durée)`);
  return (duration < 0 ? -1 : 1) * parts[name] || 0;
}

const WEEKDAYS = ['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY'];

function nextDay(value: DateTimeValue, name: unknown): DateTimeValue {
  const text = String(name).trim().toUpperCase();
  const wanted = text.length >= 3 ? WEEKDAYS.findIndex(w => w === text || w.slice(0, 3) === text) : -1;
  if (wanted < 0) throw new SqlError(`NEXT_DAY : nom de jour invalide '${String(name).trim()}'`, -171, '42815');
  return shift(value, ((wanted - dayOfWeek(toDateTime('date', value) as RpgDate) + 6) % 7) + 1);
}

// Date + n jours, l'heure d'un timestamp est conservée
function shift(value: DateTimeValue, days: number): DateTimeValue {
  const date = toDateTime('date', value) as RpgDate;
  const moved = dateFromDayNumber(dayNumber(date) + days);
  if (!moved) throw new SqlError('Dépassement de capacité de date', -183, '22008');
  return value instanceof RpgTimestamp ? new RpgTimestamp(moved, value.time, value.microseconds) : moved;
}

function lastDay(value: DateTimeValue): DateTimeValue {
  const date = toDateTime('date', value) as RpgDate;
  const day = [31, isLeapYear(date.year) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][date.month - 1];
  const last = new RpgDate(date.year, date.month, day);
  return value instanceof RpgTimestamp ? new RpgTimestamp(last, value.time, value.microseconds) : last;
}

// undefined : ce n'est pas une fonction d'extraction ou de calendrier
export function partFunction(call: CallExpr, ev: (e: SqlExpr) => any): string | number | DateTimeValue | null | undefined {
  const name = call.name;
  if (!PART_FUNCTIONS.has(name)) return undefined;
  const expected = name === 'NEXT_DAY' || name === 'EXTRACT' ? 2 : 1;
  if (call.args.length !== expected) throw new SqlError(`Nombre d'arguments invalide pour ${name}`, -170, '42605');
  const args = call.args.map(ev);
  if (args.includes(null)) return null;
  if (args[0] instanceof TimestampDuration || typeof args[0] === 'number') return durationPart(name, args[0]);
  if (name === 'EXTRACT') return extract(args[0] as string, args[1]);
  if (name === 'LAST_DAY') return lastDay(toDateTime(args[0] instanceof RpgTimestamp || (typeof args[0] === 'string' && args[0].trim().length > 10) ? 'timestamp' : 'date', args[0]));
  if (name === 'NEXT_DAY') return nextDay(toDateTime(args[0] instanceof RpgTimestamp || (typeof args[0] === 'string' && args[0].trim().length > 10) ? 'timestamp' : 'date', args[0]), args[1]);
  if (TIME_PARTS.has(name)) {
    const raw = args[0];
    const timeLike = typeof raw === 'string' && /^\d{2}[.:]\d{2}[.:]\d{2}$/.test(raw.trim());
    return timePart(name, timeLike ? toDateTime('time', raw) : typeof raw === 'string' ? toDateTime('timestamp', raw) : (raw as DateTimeValue));
  }
  return datePart(name, toDateTime('date', args[0]) as RpgDate);
}
