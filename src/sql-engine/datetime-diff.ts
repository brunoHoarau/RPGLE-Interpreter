// ADD_MONTHS, MONTHS_BETWEEN, TIMESTAMPDIFF, TIMESTAMPDIFF_BIG (réf. Db2 for i SQL).
import { RpgDate, RpgTimestamp, addToDate, daysInMonth } from '../datetime';
import type { DateTimeValue } from '../datetime';
import type { CallExpr, SqlExpr } from './expression';
import { toDateTime } from './datetime-value';
import { SqlError } from './types';

export const DIFF_FUNCTIONS = new Set(['ADD_MONTHS', 'MONTHS_BETWEEN', 'TIMESTAMPDIFF', 'TIMESTAMPDIFF_BIG']);

const isLastDay = (d: RpgDate) => d.day === daysInMonth(d.year, d.month);
const wide = (v: unknown) => v instanceof RpgTimestamp || (typeof v === 'string' && v.trim().length > 10);

// ADD_MONTHS : le dernier jour d'un mois donne le dernier jour du mois d'arrivée, sinon le jour est ramené à la fin du mois si besoin
function addMonths(value: unknown, months: number): DateTimeValue {
  const source = typeof value === 'string' ? toDateTime('date', value) : (value as DateTimeValue);
  const stamp = source instanceof RpgTimestamp ? source : undefined;
  const date = toDateTime('date', source) as RpgDate;
  const moved = addToDate(date, 'months', Math.trunc(months));
  if (!moved) throw new SqlError('Dépassement de capacité d\'une date', -183, '22008');
  const result = isLastDay(date) ? new RpgDate(moved.year, moved.month, daysInMonth(moved.year, moved.month)) : moved;
  return stamp ? new RpgTimestamp(result, stamp.time, stamp.microseconds) : result;
}

// Mois et fraction : mois entiers de l'écart année/mois, reste sur la base de mois de 31 jours (heures comprises pour un timestamp)
function monthsBetween(a: unknown, b: unknown): number {
  const stamps = wide(a) || wide(b);
  const x = toDateTime(stamps ? 'timestamp' : 'date', a) as RpgDate | RpgTimestamp;
  const y = toDateTime(stamps ? 'timestamp' : 'date', b) as RpgDate | RpgTimestamp;
  const dx = x instanceof RpgTimestamp ? x.date : x;
  const dy = y instanceof RpgTimestamp ? y.date : y;
  const months = (dx.year - dy.year) * 12 + dx.month - dy.month;
  if (dx.day === dy.day || (isLastDay(dx) && isLastDay(dy))) return months;
  const seconds = (v: RpgDate | RpgTimestamp) => (v instanceof RpgTimestamp ? v.time.hour * 3600 + v.time.minute * 60 + v.time.second + v.microseconds / 1e6 : 0);
  const days = dx.day - dy.day + (stamps ? (seconds(x) - seconds(y)) / 86400 : 0);
  return Math.trunc((months + days / 31) * 1e15) / 1e15;
}

// Durée de timestamp en texte (CHAR) → nombre d'intervalles estimés (année de 365 jours, mois de 30 jours)
function timestampDiff(interval: number, text: string, big: boolean): number {
  const m = /^\s*([+-])?\s*(\d*)\.(\d{1,6})\s*$/.exec(text);
  if (!m) throw new SqlError('TIMESTAMPDIFF : durée de timestamp invalide', -171, '42815');
  const digits = m[2].padStart(14, '0');
  const [years, months, days, hours, minutes, seconds] = [0, 4, 6, 8, 10, 12].map((at, i) => Number(digits.slice(at, at + (i === 0 ? 4 : 2))));
  const micros = Number(m[3].padEnd(6, '0'));
  const totalDays = days + months * 30 + years * 365;
  const totalHours = hours + totalDays * 24;
  const totalMinutes = minutes + totalHours * 60;
  const totalSeconds = seconds + totalMinutes * 60;
  const value = ((): number => {
    switch (interval) {
      case 1: return big ? micros + totalSeconds * 1e6 : micros + (seconds + minutes * 60) * 1e6;
      case 2: return totalSeconds;
      case 4: return totalMinutes;
      case 8: return totalHours;
      case 16: return totalDays;
      case 32: return Math.trunc((days + months * 30) / 7) + years * 52;
      case 64: return months + years * 12;
      case 128: return Math.trunc((months + years * 12) / 3);
      case 256: return years;
      default: throw new SqlError(`TIMESTAMPDIFF : intervalle ${interval} invalide`, -171, '42815');
    }
  })();
  return (m[1] === '-' ? -value : value) || 0;
}

// undefined : ce n'est pas une de ces fonctions
export function diffFunction(call: CallExpr, ev: (e: SqlExpr) => any): number | DateTimeValue | null | undefined {
  const name = call.name;
  if (!DIFF_FUNCTIONS.has(name)) return undefined;
  if (call.args.length !== 2) throw new SqlError(`Nombre d'arguments invalide pour ${name}`, -170, '42605');
  const [first, second] = call.args.map(ev);
  if (first === null || second === null) return null;
  if (name === 'ADD_MONTHS') return addMonths(first, Number(second));
  if (name === 'MONTHS_BETWEEN') return monthsBetween(first, second);
  return timestampDiff(Number(first), String(second), name === 'TIMESTAMPDIFF_BIG');
}
