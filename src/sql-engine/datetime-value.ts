// Valeurs DATE, TIME et TIMESTAMP du moteur SQL : lecture des chaînes (formats IBM SQL standard), conversions et comparaison.
// Un opérande chaîne comparé à une valeur date/heure est converti dans le type de celle-ci (réf. Db2 for i SQL : datetime values).
import { RpgDate, RpgTime, RpgTimestamp, compareDateTime, dateFromDayNumber, dayNumber, fromClock, isDateTime, parseIso } from '../datetime';
import type { DateTimeKind, DateTimeValue } from '../datetime';
import { parseFormatted } from '../datefmt';
import { SqlError } from './types';

const FORMATS = ['*iso', '*usa', '*eur', '*jis'];

const invalid = (kind: DateTimeKind, shown: unknown) =>
  new SqlError(`Représentation chaîne ${kind === 'date' ? 'de date' : kind === 'time' ? 'd\'heure' : 'd\'horodatage'} invalide : '${String(shown)}'`, -180, '22007');

function parseWith(kind: 'date' | 'time', text: string): DateTimeValue | undefined {
  for (const format of FORMATS) {
    const value = parseFormatted(kind, text, format);
    if (value) return value;
  }
  return undefined;
}

// 'yyyy-mm-dd-hh.mm.ss[.ffffff]' ou 'yyyy-mm-dd hh:mm:ss[.ffffff]' ; une date seule donne minuit
function parseTimestamp(text: string): DateTimeValue | undefined {
  const m = /^(\d{4}-\d{2}-\d{2})(?:[- ](\d{2})[.:](\d{2})[.:](\d{2})(?:\.(\d{1,12}))?)?$/.exec(text);
  if (!m) return undefined;
  const fraction = (m[5] ?? '').slice(0, 6).padEnd(6, '0');
  return parseIso('timestamp', `${m[1]}-${m[2] ?? '00'}.${m[3] ?? '00'}.${m[4] ?? '00'}.${fraction}`);
}

// Chaîne → valeur du type demandé ; une chaîne de timestamp donne aussi sa date ou son heure
function parseText(kind: DateTimeKind, raw: string): DateTimeValue | undefined {
  const text = raw.trim();
  if (kind === 'timestamp') return parseTimestamp(text);
  if (kind === 'date' && /^\d{7}$/.test(text)) {
    const year = Number(text.slice(0, 4));
    const day = Number(text.slice(4));
    return day >= 1 && day <= 366 ? dateFromYearDay(year, day) : undefined;
  }
  const stamp = text.length > 10 ? parseTimestamp(text) as RpgTimestamp | undefined : undefined;
  if (stamp) return kind === 'date' ? stamp.date : stamp.time;
  return parseWith(kind, text);
}

function dateFromYearDay(year: number, day: number): RpgDate | undefined {
  const date = dateFromDayNumber(dayNumber(new RpgDate(year, 1, 1)) + day - 1);
  return date?.year === year ? date : undefined;
}

// Valeur quelconque → valeur du type `kind`, ou SQLCOD -180 (chaîne invalide) / -401 (types incompatibles)
export function toDateTime(kind: DateTimeKind, value: unknown): DateTimeValue {
  if (isDateTime(value)) {
    if (value.kind === kind) return value;
    if (value instanceof RpgTimestamp && kind !== 'timestamp') return kind === 'date' ? value.date : value.time;
    if (value instanceof RpgDate && kind === 'timestamp') return new RpgTimestamp(value, new RpgTime(0, 0, 0), 0);
    if (value instanceof RpgDate && kind === 'time') return new RpgTime(0, 0, 0);
    throw new SqlError(`Un ${value.kind} ne peut pas être converti en ${kind}`, -401, '42818');
  }
  if (typeof value === 'string') {
    const parsed = parseText(kind, value);
    if (!parsed) throw invalid(kind, value.trim());
    return parsed;
  }
  if (typeof value === 'number' && kind === 'date') {
    const date = value > 0 && value <= 3652059 ? dateFromDayNumber(Math.trunc(value)) : undefined;
    if (!date) throw invalid(kind, value);
    return date;
  }
  throw new SqlError(`Un opérande de type ${typeof value} ne peut pas être converti en ${kind}`, -401, '42818');
}

// Comparaison avec au moins une valeur date/heure : l'autre opérande est converti ; date et timestamp se comparent en timestamp
export function compareDateTimes(left: unknown, right: unknown): number {
  const kind = (v: unknown) => (isDateTime(v) ? v.kind : undefined);
  const kl = kind(left);
  const kr = kind(right);
  const target: DateTimeKind = kl && kr ? (kl === kr ? kl : kl === 'timestamp' || kr === 'timestamp' ? 'timestamp' : kl) : (kl ?? kr)!;
  return compareDateTime(toDateTime(target, left), toDateTime(target, right));
}

// Instant présent, lu dans l'horloge de l'interpréteur (celle des tests quand elle est injectée)
export function currentValue(kind: DateTimeKind, now: Date): DateTimeValue {
  return fromClock(kind, now);
}
