// VARCHAR_FORMAT / TO_CHAR d'un horodatage, CHAR d'une date ou d'une heure, TIMESTAMP_ISO (réf. Db2 for i SQL).
import { NotSupportedError } from '../errors';
import { RpgDate, RpgTime, RpgTimestamp, dayNumber, isDateTime } from '../datetime';
import type { DateTimeValue } from '../datetime';
import { formatDateTimeText } from '../datefmt';
import type { CallExpr, SqlExpr } from './expression';
import { DAYS, MONTHS, dayOfWeek, dayOfYear, isoWeek, isoYear } from './datetime-parts';
import { parseTimestampFormat } from './datetime-parse';
import { tokenizeFormat } from './datetime-format-elements';
import { toDateTime } from './datetime-value';
import { SqlError } from './types';
import type { HostVariables } from './types';

const pad = (n: number | string, width: number) => String(n).padStart(width, '0');
const cased = (name: string, form: string) => (form === form.toUpperCase() ? name.toUpperCase() : form === form.toLowerCase() ? name.toLowerCase() : name);

function formatElement(element: string, ts: RpgTimestamp): string {
  const { date: d, time: t } = ts;
  const hour12 = t.hour % 12 === 0 ? 12 : t.hour % 12;
  const fraction = /^FF(\d*)$/.exec(element);
  if (fraction) return pad(ts.microseconds, 6).padEnd(fraction[1] ? Number(fraction[1]) : 6, '0').slice(0, fraction[1] ? Number(fraction[1]) : 6);
  switch (element) {
    case 'AM': case 'PM': return t.hour < 12 ? 'AM' : 'PM';
    case 'A.M.': case 'P.M.': return t.hour < 12 ? 'A.M.' : 'P.M.';
    case 'CC': return pad(Math.ceil(d.year / 100), 2);
    case 'DAY': case 'Day': case 'day': return cased(DAYS[dayOfWeek(d)], element);
    case 'DY': case 'Dy': case 'dy': return cased(DAYS[dayOfWeek(d)].slice(0, 3), element);
    case 'D': return String(dayOfWeek(d) + 1);
    case 'DD': return pad(d.day, 2);
    case 'DDD': return pad(dayOfYear(d), 3);
    case 'HH': case 'HH12': return pad(hour12, 2);
    case 'HH24': return pad(t.hour, 2);
    case 'ID': return String((dayOfWeek(d) + 6) % 7 + 1);
    case 'IW': return pad(isoWeek(d), 2);
    case 'I': case 'IY': case 'IYY': case 'IYYY': return pad(isoYear(d), 4).slice(4 - element.length);
    case 'J': return pad(dayNumber(d) + 1721425, 7);
    case 'MI': return pad(t.minute, 2);
    case 'MM': return pad(d.month, 2);
    case 'MONTH': case 'Month': case 'month': return cased(MONTHS[d.month - 1], element);
    case 'MON': case 'Mon': case 'mon': return cased(MONTHS[d.month - 1].slice(0, 3), element);
    case 'MS': return pad(ts.microseconds, 6).slice(0, 3);
    case 'NNNNNN': case 'US': return pad(ts.microseconds, 6);
    case 'Q': return String(Math.ceil(d.month / 3));
    case 'SS': return pad(t.second, 2);
    case 'SSSSS': return pad(t.hour * 3600 + t.minute * 60 + t.second, 5);
    case 'W': return String(Math.ceil(d.day / 7));
    case 'WW': return pad(Math.ceil(dayOfYear(d) / 7), 2);
    case 'RR': case 'Y': case 'YY': case 'YYY': case 'RRRR': case 'YYYY': {
      const width = element === 'RRRR' ? 4 : element.length;
      return pad(d.year, 4).slice(4 - Math.min(width, 4));
    }
    default: throw new SqlError(`Élément de format ${element} invalide`, -171, '42815');
  }
}

export function formatTimestamp(ts: RpgTimestamp, format: string): string {
  return tokenizeFormat(format).map(t => ('element' in t ? formatElement(t.element, ts) : t.separator)).join('');
}

// CHAR / VARCHAR d'une date, d'une heure ou d'un horodatage ; second argument : ISO, USA, EUR, JIS (LOCAL non simulé)
export function charOfDateTime(value: DateTimeValue, format?: unknown): string {
  if (format === undefined || format === null) return String(value);
  const name = String(format).toUpperCase();
  if (name === 'LOCAL') throw new NotSupportedError('CHAR(date, LOCAL) : format du travail non simulé');
  if (value instanceof RpgTimestamp) throw new SqlError('Le second argument de CHAR est interdit pour un horodatage', -171, '42815');
  if (!['ISO', 'USA', 'EUR', 'JIS'].includes(name)) throw new SqlError(`Format ${name} invalide`, -171, '42815');
  return formatDateTimeText(value, `*${name.toLowerCase()}`);
}

const NAMES = new Set(['VARCHAR_FORMAT', 'TO_CHAR', 'TIMESTAMP_FORMAT', 'TO_DATE', 'TO_TIMESTAMP', 'TIMESTAMP_ISO']);

// undefined : ce n'est pas une de ces fonctions
export function formatFunction(call: CallExpr, ev: (e: SqlExpr) => any, hostVars: HostVariables): string | RpgTimestamp | null | undefined {
  const name = call.name;
  if (!NAMES.has(name)) return undefined;
  const [min, max] = name === 'TIMESTAMP_ISO' ? [1, 1] : name === 'VARCHAR_FORMAT' || name === 'TO_CHAR' ? [1, 2] : [2, 3];
  if (call.args.length < min || call.args.length > max) throw new SqlError(`Nombre d'arguments invalide pour ${name}`, -170, '42605');
  const args = call.args.map(ev);
  if (args.slice(0, 2).includes(null)) return null;
  const now = hostVars.now?.() ?? new Date();
  if (name === 'TIMESTAMP_ISO') {
    if (args[0] instanceof RpgTime) return new RpgTimestamp(toDateTime('date', fromClockDate(now)) as RpgDate, args[0], 0);
    return toDateTime('timestamp', args[0]) as RpgTimestamp;
  }
  if (name.startsWith('TO_') && name !== 'TO_CHAR' || name === 'TIMESTAMP_FORMAT') {
    return parseTimestampFormat(String(args[0]), String(args[1]), args[2] === undefined ? 6 : Number(args[2]), now);
  }
  // VARCHAR_FORMAT(horodatage[, format]) ; une chaîne exige un format ; les nombres (format numérique) ne sont pas supportés
  if (typeof args[0] === 'number') throw new NotSupportedError(`${name} d'un nombre (format numérique)`);
  if (typeof args[0] === 'string' && args.length === 1) return args[0];
  if (isDateTime(args[0]) && args[0] instanceof RpgTime) throw new SqlError(`${name} d'une heure`, -401, '42818');
  const stamp = toDateTime('timestamp', args[0]) as RpgTimestamp;
  return args.length === 1 ? String(stamp) : formatTimestamp(stamp, String(args[1]));
}

const fromClockDate = (now: Date) => new RpgDate(now.getFullYear(), now.getMonth() + 1, now.getDate());
