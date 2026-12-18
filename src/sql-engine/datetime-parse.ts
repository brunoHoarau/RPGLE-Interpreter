// TIMESTAMP_FORMAT / TO_DATE / TO_TIMESTAMP : lecture d'une chaîne selon un format (réf. Db2 for i SQL).
import { NotSupportedError } from '../errors';
import { RpgDate, RpgTime, RpgTimestamp, dateFromDayNumber, dayNumber, makeDate } from '../datetime';
import { DAYS, MONTHS, dayOfWeek } from './datetime-parts';
import { SEPARATORS, componentsOf, tokenizeFormat } from './datetime-format-elements';
import { SqlError } from './types';

const invalid = (text: string) => new SqlError(`Représentation chaîne d'horodatage invalide : '${text}'`, -180, '22007');
const badFormat = (format: string, why: string) => new SqlError(`Chaîne de format invalide '${format}' : ${why}`, -171, '42815');
const MAX_DIGITS: { [element: string]: number } = { Y: 1, YY: 2, YYY: 3, YYYY: 4, RR: 2, RRRR: 4, MM: 2, DD: 2, DDD: 3, HH: 2, HH12: 2, HH24: 2, MI: 2, SS: 2, SSSSS: 5, J: 7, D: 1, NNNNNN: 6 };
const UNSUPPORTED_INPUT = new Set(['CC', 'ID', 'IW', 'I', 'IY', 'IYY', 'IYYY', 'MS', 'US', 'Q', 'W', 'WW']);

// RR : année ajustée selon les deux derniers chiffres de l'année courante
function adjustedYear(rr: number, current: number): number {
  const century = Math.floor(current / 100);
  const last = current % 100;
  if (last <= 50) return (rr >= 50 ? century - 1 : century) * 100 + rr;
  return (rr < 50 ? century + 1 : century) * 100 + rr;
}

export function parseTimestampFormat(text: string, format: string, precision: number, now: Date): RpgTimestamp {
  const tokens = tokenizeFormat(format);
  const seen = new Set<string>();
  for (const t of tokens) {
    if (!('element' in t)) continue;
    if (UNSUPPORTED_INPUT.has(t.element)) throw badFormat(format, `élément ${t.element} réservé à VARCHAR_FORMAT`);
    for (const component of componentsOf(t.element)) {
      if (seen.has(component)) throw badFormat(format, `composante ${component} en double`);
      seen.add(component);
    }
  }
  if (precision < 0 || precision > 12) throw badFormat(format, 'précision invalide');
  if (precision > 6) throw new NotSupportedError('TIMESTAMP_FORMAT avec une précision supérieure à 6 : seules les microsecondes sont représentées');
  const input = text;
  let at = 0;
  const skip = () => { while (at < input.length && SEPARATORS.includes(input[at])) at++; };
  const v: { year?: number; yearDigits?: number; month?: number; day?: number; dayOfYear?: number; julian?: number; hour?: number; hour24?: boolean; minute?: number; second?: number;
    seconds?: number; micro?: number; pm?: boolean; weekday?: number } = {};
  skip();
  for (const t of tokens) {
    if (!('element' in t)) continue;
    const e = t.element;
    const fraction = /^FF(\d*)$/.exec(e);
    if (fraction || MAX_DIGITS[e] !== undefined) {
      const max = fraction ? (fraction[1] ? Number(fraction[1]) : 6) : MAX_DIGITS[e];
      const digits = /^\d*/.exec(input.slice(at, at + max))![0];
      if (digits === '') throw invalid(text);
      at += digits.length;
      const n = Number(digits);
      if (fraction || e === 'NNNNNN') {
        const padded = digits.padEnd(12, '0');
        if (/[1-9]/.test(padded.slice(6))) throw new NotSupportedError('TIMESTAMP_FORMAT : fractions de seconde au-delà de 6 chiffres');
        v.micro = Number(padded.slice(0, 6));
      } else if (e === 'DD') v.day = n;
      else if (e === 'DDD') v.dayOfYear = n;
      else if (e === 'MM') v.month = n;
      else if (e === 'HH' || e === 'HH12') { v.hour = n; v.hour24 = false; }
      else if (e === 'HH24') { v.hour = n; v.hour24 = true; }
      else if (e === 'MI') v.minute = n;
      else if (e === 'SS') v.second = n;
      else if (e === 'SSSSS') v.seconds = n;
      else if (e === 'J') v.julian = n;
      else if (e === 'D') v.weekday = n;
      else { v.year = n; v.yearDigits = digits.length; }
    } else if (['AM', 'PM', 'A.M.', 'P.M.'].includes(e)) {
      const m = /^([ap])\.?m\.?/i.exec(input.slice(at));
      if (!m) throw invalid(text);
      at += m[0].length;
      v.pm = m[1].toLowerCase() === 'p';
    } else {
      const m = /^[A-Za-z]+/.exec(input.slice(at));
      const word = m?.[0].toLowerCase();
      if (!word) throw invalid(text);
      at += word.length;
      if (/^DAY|^Day|^day/.test(e)) {
        const index = DAYS.findIndex(d => d.toLowerCase() === word);
        if (index < 0) throw invalid(text);
        v.weekday = index + 1;
      } else if (/^DY|^Dy|^dy/.test(e)) {
        const index = DAYS.findIndex(d => d.slice(0, 3).toLowerCase() === word);
        if (index < 0) throw invalid(text);
        v.weekday = index + 1;
      } else {
        const index = MONTHS.findIndex(mo => (/^MONTH|^Month|^month/.test(e) ? mo : mo.slice(0, 3)).toLowerCase() === word);
        if (index < 0) throw invalid(text);
        v.month = index + 1;
      }
    }
    skip();
  }
  if (at < input.length) throw invalid(text);

  // Année : composantes absentes = année et mois courants, jour 1
  const current = now.getFullYear();
  let year = v.year ?? current;
  if (v.year !== undefined && v.yearDigits !== undefined) {
    const raw = v.year;
    const element = tokens.find(t => 'element' in t && ['Y', 'YY', 'YYY', 'YYYY', 'RR', 'RRRR'].includes(t.element)) as { element: string };
    if (element.element === 'Y') year = Math.floor(current / 10) * 10 + raw;
    else if (element.element === 'YY') year = Math.floor(current / 100) * 100 + raw;
    else if (element.element === 'YYY') year = Math.floor(current / 1000) * 1000 + raw;
    else if (element.element === 'RR' || (element.element === 'RRRR' && v.yearDigits <= 2)) year = adjustedYear(raw, current);
    else year = raw;
  }
  let date: RpgDate | undefined;
  if (v.julian !== undefined) {
    date = dateFromDayNumber(v.julian - 1721425);
  } else if (v.dayOfYear !== undefined) {
    const first = makeDate(year, 1, 1);
    date = first && v.dayOfYear >= 1 && v.dayOfYear <= 366 ? dateFromDayNumber(dayNumber(first) + v.dayOfYear - 1) : undefined;
    if (date && date.year !== year) date = undefined;
  } else {
    date = makeDate(year, v.month ?? now.getMonth() + 1, v.day ?? 1);
  }
  if (!date) throw invalid(text);
  if (v.weekday !== undefined && v.weekday !== dayOfWeek(date) + 1) throw invalid(text);

  let hour = 0, minute = v.minute ?? 0, second = v.second ?? 0;
  if (v.seconds !== undefined) {
    if (v.seconds > 86400) throw invalid(text);
    [hour, minute, second] = [Math.floor(v.seconds / 3600), Math.floor((v.seconds % 3600) / 60), v.seconds % 60];
  } else if (v.hour !== undefined) {
    if (v.hour24) hour = v.hour;
    else if (v.hour >= 1 && v.hour <= 12) hour = (v.hour % 12) + (v.pm ? 12 : 0);
    else throw invalid(text);
  }
  const time = hour <= 24 && minute <= 59 && second <= 59 ? (hour === 24 && (minute || second) ? undefined : new RpgTime(hour, minute, second)) : undefined;
  if (!time) throw invalid(text);
  const factor = 10 ** (6 - Math.min(precision, 6));
  return new RpgTimestamp(date, time, Math.floor((v.micro ?? 0) / factor) * factor);
}
