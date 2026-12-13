// Formats externes de date et d'heure (%CHAR, %DATE, %TIME) avec leur séparateur par défaut.
// Réf. ILE RPG : tables des formats de date (RPG et externes) et de temps.
import { DateTimeKind, DateTimeValue, highValue, lowValue, RpgDate, RpgTime, RpgTimestamp, makeDate, makeTime, parseIso } from './datetime';
import { RpgError, STATUS_DATE_OVERFLOW, incompatibleTypes } from './errors';

const pad = (n: number, width: number) => String(n).padStart(width, '0');

function dayOfYear(d: RpgDate): number {
  return Math.round((Date.UTC(d.year, d.month - 1, d.day) - Date.UTC(d.year, 0, 1)) / 86400000) + 1;
}

// Fenêtre des années à 2 chiffres : 1940 à 2039
const fromTwoDigits = (yy: number) => (yy >= 40 ? 1900 : 2000) + yy;

function toTwoDigits(year: number, format: string): number {
  if (year < 1940 || year > 2039) throw overflow(year, format);
  return year % 100;
}

// Siècle sur 1 chiffre : 0 = 1900 ... 9 = 2800
function toCentury(year: number, format: string): { c: number; yy: number } {
  if (year < 1900 || year > 2899) throw overflow(year, format);
  return { c: Math.floor(year / 100) - 19, yy: year % 100 };
}

function overflow(year: number, format: string): RpgError {
  return new RpgError(STATUS_DATE_OVERFLOW, `L'année ${year} est hors de la plage du format ${format.toUpperCase()} (RNX0113)`);
}

interface DateFormat {
  pattern: RegExp;
  read(m: number[]): RpgDate | undefined;
  write(d: RpgDate, format: string): string;
}

const monthDay = (year: number, month: number, day: number) => makeDate(year, month, day);
const fromDayOfYear = (year: number, day: number): RpgDate | undefined => {
  const first = new Date(Date.UTC(year, 0, 1) + (day - 1) * 86400000);
  return day >= 1 && first.getUTCFullYear() === year ? makeDate(year, first.getUTCMonth() + 1, first.getUTCDate()) : undefined;
};

const DATE_FORMATS: { [name: string]: DateFormat } = {
  '*iso': { pattern: /^(\d{4})-(\d{2})-(\d{2})$/, read: m => monthDay(m[0], m[1], m[2]), write: d => `${pad(d.year, 4)}-${pad(d.month, 2)}-${pad(d.day, 2)}` },
  '*jis': { pattern: /^(\d{4})-(\d{2})-(\d{2})$/, read: m => monthDay(m[0], m[1], m[2]), write: d => `${pad(d.year, 4)}-${pad(d.month, 2)}-${pad(d.day, 2)}` },
  '*usa': { pattern: /^(\d{2})\/(\d{2})\/(\d{4})$/, read: m => monthDay(m[2], m[0], m[1]), write: d => `${pad(d.month, 2)}/${pad(d.day, 2)}/${pad(d.year, 4)}` },
  '*eur': { pattern: /^(\d{2})\.(\d{2})\.(\d{4})$/, read: m => monthDay(m[2], m[1], m[0]), write: d => `${pad(d.day, 2)}.${pad(d.month, 2)}.${pad(d.year, 4)}` },
  '*dmyy': { pattern: /^(\d{2})\/(\d{2})\/(\d{4})$/, read: m => monthDay(m[2], m[1], m[0]), write: d => `${pad(d.day, 2)}/${pad(d.month, 2)}/${pad(d.year, 4)}` },
  '*mdyy': { pattern: /^(\d{2})\/(\d{2})\/(\d{4})$/, read: m => monthDay(m[2], m[0], m[1]), write: d => `${pad(d.month, 2)}/${pad(d.day, 2)}/${pad(d.year, 4)}` },
  '*yymd': { pattern: /^(\d{4})\/(\d{2})\/(\d{2})$/, read: m => monthDay(m[0], m[1], m[2]), write: d => `${pad(d.year, 4)}/${pad(d.month, 2)}/${pad(d.day, 2)}` },
  '*longjul': { pattern: /^(\d{4})\/(\d{3})$/, read: m => fromDayOfYear(m[0], m[1]), write: d => `${pad(d.year, 4)}/${pad(dayOfYear(d), 3)}` },
  '*mdy': { pattern: /^(\d{2})\/(\d{2})\/(\d{2})$/, read: m => monthDay(fromTwoDigits(m[2]), m[0], m[1]), write: (d, f) => `${pad(d.month, 2)}/${pad(d.day, 2)}/${pad(toTwoDigits(d.year, f), 2)}` },
  '*dmy': { pattern: /^(\d{2})\/(\d{2})\/(\d{2})$/, read: m => monthDay(fromTwoDigits(m[2]), m[1], m[0]), write: (d, f) => `${pad(d.day, 2)}/${pad(d.month, 2)}/${pad(toTwoDigits(d.year, f), 2)}` },
  '*ymd': { pattern: /^(\d{2})\/(\d{2})\/(\d{2})$/, read: m => monthDay(fromTwoDigits(m[0]), m[1], m[2]), write: (d, f) => `${pad(toTwoDigits(d.year, f), 2)}/${pad(d.month, 2)}/${pad(d.day, 2)}` },
  '*jul': { pattern: /^(\d{2})\/(\d{3})$/, read: m => fromDayOfYear(fromTwoDigits(m[0]), m[1]), write: (d, f) => `${pad(toTwoDigits(d.year, f), 2)}/${pad(dayOfYear(d), 3)}` },
  '*cymd': { pattern: /^(\d)(\d{2})\/(\d{2})\/(\d{2})$/, read: m => monthDay(1900 + m[0] * 100 + m[1], m[2], m[3]), write: (d, f) => { const c = toCentury(d.year, f); return `${c.c}${pad(c.yy, 2)}/${pad(d.month, 2)}/${pad(d.day, 2)}`; } },
  '*cmdy': { pattern: /^(\d)(\d{2})\/(\d{2})\/(\d{2})$/, read: m => monthDay(1900 + m[0] * 100 + m[3], m[1], m[2]), write: (d, f) => { const c = toCentury(d.year, f); return `${c.c}${pad(d.month, 2)}/${pad(d.day, 2)}/${pad(c.yy, 2)}`; } },
  '*cdmy': { pattern: /^(\d)(\d{2})\/(\d{2})\/(\d{2})$/, read: m => monthDay(1900 + m[0] * 100 + m[3], m[2], m[1]), write: (d, f) => { const c = toCentury(d.year, f); return `${c.c}${pad(d.day, 2)}/${pad(d.month, 2)}/${pad(c.yy, 2)}`; } },
};

interface TimeFormat {
  pattern: RegExp;
  read(m: string[]): RpgTime | undefined;
  write(t: RpgTime): string;
}

const hms = (sep: string) => (t: RpgTime) => `${pad(t.hour, 2)}${sep}${pad(t.minute, 2)}${sep}${pad(t.second, 2)}`;
const readHms = (m: string[]) => makeTime(Number(m[0]), Number(m[1]), Number(m[2]));

const TIME_FORMATS: { [name: string]: TimeFormat } = {
  '*iso': { pattern: /^(\d{2})\.(\d{2})\.(\d{2})$/, read: readHms, write: hms('.') },
  '*eur': { pattern: /^(\d{2})\.(\d{2})\.(\d{2})$/, read: readHms, write: hms('.') },
  '*jis': { pattern: /^(\d{2}):(\d{2}):(\d{2})$/, read: readHms, write: hms(':') },
  '*hms': { pattern: /^(\d{2}):(\d{2}):(\d{2})$/, read: readHms, write: hms(':') },
  // *USA : hh:mm AM|PM, sans les secondes
  '*usa': {
    pattern: /^(\d{2}):(\d{2}) (AM|PM)$/,
    read: m => {
      const hour = Number(m[0]);
      if (hour < 1 || hour > 12) return undefined;
      return makeTime((hour % 12) + (m[2] === 'PM' ? 12 : 0), Number(m[1]), 0);
    },
    write: t => `${pad(t.hour % 12 === 0 ? 12 : t.hour % 12, 2)}:${pad(t.minute, 2)} ${t.hour >= 12 && t.hour < 24 ? 'PM' : 'AM'}`,
  },
};

export type FormatKind = 'date' | 'time';

// --- Séparateurs : *DMY- , *HMS& , *ISO0 (sans séparateur) ---
// Les tables ci-dessus décrivent le séparateur par défaut ; le séparateur choisi le remplace dans le texte.

interface SplitFormat { base: string; sep?: string }   // sep : le caractère choisi, '0' pour « sans séparateur »

const SEPARATED = /^(\*[a-z]+)(0|[\/\-.,&:])?$/;

function splitFormat(format: string): SplitFormat | undefined {
  const m = SEPARATED.exec(format.toLowerCase());
  return m ? { base: m[1], sep: m[2] } : undefined;
}

const DATE_DEFAULT_SEP = (base: string) => (base === '*iso' || base === '*jis' ? '-' : base === '*eur' ? '.' : '/');
const TIME_DEFAULT_SEP = (base: string) => (base === '*iso' || base === '*eur' ? '.' : ':');

function validSeparators(kind: FormatKind, base: string): string {
  if (kind === 'date') return ['*iso', '*jis', '*usa', '*eur'].includes(base) ? DATE_DEFAULT_SEP(base) : '/-.,&';
  return base === '*hms' ? ':.,&' : TIME_DEFAULT_SEP(base);
}

// Un format accepté pour une date, une heure, ou les deux (*ISO, *USA, *EUR, *JIS), avec son séparateur.
// allowZero : suffixe 0 (sans séparateur), réservé aux fonctions intégrées
export function formatKinds(name: string, allowZero = true): FormatKind[] {
  const split = splitFormat(name);
  if (!split) return [];
  const kinds: FormatKind[] = [];
  const check = (kind: FormatKind, known: boolean) => {
    if (!known) return;
    if (split.sep === undefined || (split.sep === '0' ? allowZero : validSeparators(kind, split.base).includes(split.sep))) kinds.push(kind);
  };
  check('date', split.base in DATE_FORMATS);
  check('time', split.base in TIME_FORMATS);
  return kinds;
}

// Format sans séparateur superflu : *DMY/ s'écrit *DMY
export function normalizeFormat(kind: FormatKind, format: string): string {
  const split = splitFormat(format)!;
  const fallback = kind === 'date' ? DATE_DEFAULT_SEP(split.base) : TIME_DEFAULT_SEP(split.base);
  return split.sep === undefined || split.sep === fallback ? split.base : `${split.base}${split.sep}`;
}

function defaultSeparator(kind: FormatKind, base: string): string {
  return kind === 'date' ? DATE_DEFAULT_SEP(base) : TIME_DEFAULT_SEP(base);
}

// Texte en séparateur par défaut -> texte du format
function withSeparator(text: string, kind: FormatKind, split: SplitFormat): string {
  const fallback = defaultSeparator(kind, split.base);
  if (split.sep === undefined || split.sep === fallback) return text;
  return text.split(fallback).join(split.sep === '0' ? '' : split.sep === '&' ? ' ' : split.sep);
}

// Texte du format -> texte en séparateur par défaut ; undefined s'il ne respecte pas le séparateur
function withDefaultSeparator(text: string, kind: FormatKind, split: SplitFormat, sample: string): string | undefined {
  const fallback = defaultSeparator(kind, split.base);
  if (split.sep === undefined || split.sep === fallback) return text;
  if (split.sep === '0') return insertSeparators(text, sample, fallback);
  const chosen = split.sep === '&' ? ' ' : split.sep;
  return text.includes(fallback) ? undefined : text.split(chosen).join(fallback);
}

// Remet les séparateurs (leurs positions viennent d'un exemple du format) dans un texte qui n'en a pas
function insertSeparators(text: string, sample: string, separators: string): string | undefined {
  const bare = sample.split('').filter(c => !separators.includes(c)).length;
  if (text.length !== bare || separators.includes(text)) return undefined;
  let out = '';
  let i = 0;
  for (const c of sample) out += separators.includes(c) ? c : text[i++];
  return out;
}

const SAMPLE_DATE = new RpgDate(2000, 1, 1);
const SAMPLE_TIME = new RpgTime(1, 1, 1);
const SAMPLE_TIMESTAMP = '2000-01-01-01.01.01.000000';

export function formatDateValue(value: RpgDate, format: string): string {
  const split = splitFormat(format)!;
  return withSeparator(DATE_FORMATS[split.base].write(value, split.base), 'date', split);
}

export function formatTimeValue(value: RpgTime, format: string): string {
  const split = splitFormat(format)!;
  return withSeparator(TIME_FORMATS[split.base].write(value), 'time', split);
}

// undefined si le texte ne respecte pas le format ou n'est pas une valeur valide
export function parseDateValue(text: string, format: string): RpgDate | undefined {
  const split = splitFormat(format)!;
  const spec = DATE_FORMATS[split.base];
  const plain = withDefaultSeparator(text, 'date', split, spec.write(SAMPLE_DATE, split.base));
  const match = plain === undefined ? null : spec.pattern.exec(plain);
  return match ? spec.read(match.slice(1).map(Number)) : undefined;
}

export function parseTimeValue(text: string, format: string): RpgTime | undefined {
  const split = splitFormat(format)!;
  const spec = TIME_FORMATS[split.base];
  const plain = withDefaultSeparator(text, 'time', split, spec.write(SAMPLE_TIME));
  const match = plain === undefined ? null : spec.pattern.exec(plain);
  return match ? spec.read(match.slice(1)) : undefined;
}

// Lecture d'un texte pour %DATE, %TIME ou %TIMESTAMP ; sans format : *ISO
export function parseFormatted(kind: DateTimeKind, text: string, format?: string): DateTimeValue | undefined {
  if (kind === 'timestamp') {
    if (format?.toLowerCase() !== '*iso0') return parseIso(kind, text);
    const plain = insertSeparators(text, SAMPLE_TIMESTAMP, '-.');
    return plain === undefined ? undefined : parseIso(kind, plain);
  }
  if (!format) return parseIso(kind, text);
  if (!formatKinds(format).includes(kind)) throw incompatibleTypes(`%${kind.toUpperCase()}(texte : ${format.toUpperCase()})`);
  return kind === 'date' ? parseDateValue(text, format) : parseTimeValue(text, format);
}

// %CHAR(valeur : format) ; un timestamp n'a que les formats *ISO et *ISO0
export function formatDateTimeText(value: DateTimeValue, format: string): string {
  const name = `%CHAR(${value.kind} : ${format.toUpperCase()})`;
  if (value instanceof RpgTimestamp) {
    const f = format.toLowerCase();
    if (f !== '*iso' && f !== '*iso0') throw incompatibleTypes(name);
    return f === '*iso0' ? value.toString().replace(/[-.]/g, '') : value.toString();
  }
  if (!formatKinds(format).includes(value.kind)) throw incompatibleTypes(name);
  return value instanceof RpgDate ? formatDateValue(value, format) : formatTimeValue(value, format);
}

// Format effectif d'une valeur : celui de la déclaration, sinon le format par défaut (CTL-OPT) ; *ISO si rien n'est précisé
export interface DefaultFormats { date: string; time: string }
export const ISO_FORMATS: DefaultFormats = { date: '*iso', time: '*iso' };

export function formatOfType(kind: DateTimeKind, declared: string | undefined, defaults: DefaultFormats): string {
  return kind === 'timestamp' ? '*iso' : declared ?? defaults[kind];
}

// Octets d'une date ou d'une heure dans son format : 10 en *ISO, 6 en *JUL, 9 en *CYMD...
export function dateTimeBytes(kind: DateTimeKind, format: string | undefined): number {
  if (kind === 'timestamp') return 26;
  const f = format ?? '*iso';
  return kind === 'date' ? formatDateValue(new RpgDate(2000, 1, 1), f).length : formatTimeValue(new RpgTime(0, 0, 0), f).length;
}

// Texte d'une date ou d'une heure pour DSPLY et %CHAR sans format
export function displayText(value: DateTimeValue, declared: string | undefined, defaults: DefaultFormats): string {
  return formatDateTimeText(value, formatOfType(value.kind, declared, defaults));
}

// *LOVAL, *HIVAL et valeur par défaut : les formats à 2 chiffres d'année vont de 1940 à 2039, ceux à 3 chiffres de 1900 à 2899
export function limitValue(kind: DateTimeKind, format: string | undefined, high: boolean): DateTimeValue {
  const f = splitFormat(format ?? '*iso')!.base;
  if (kind === 'date' && /^\*(mdy|dmy|ymd|jul)$/.test(f)) return high ? new RpgDate(2039, 12, 31) : new RpgDate(1940, 1, 1);
  if (kind === 'date' && /^\*c(ymd|mdy|dmy)$/.test(f)) return high ? new RpgDate(2899, 12, 31) : new RpgDate(1900, 1, 1);
  return high ? highValue(kind) : lowValue(kind);
}
