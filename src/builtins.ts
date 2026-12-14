// Fonctions intégrées supportées. Cette table est la seule source de vérité :
// le runtime les exécute, le parser refuse dès l'analyse celles qui n'y sont pas.

import { DateTimeKind, DurationUnit, RpgDate, RpgDuration, RpgTime, RpgTimestamp, diffDateTime, fromClock, isDateTime, kindOf, parseIso, subdt, unitFromName } from './datetime';
import { checkFloat, floatFromText } from './float';
import { describeValue } from './datatypes';
import { allocate, reallocate } from './pointers';
import { parseFormatted } from './datefmt';
import { NotSupportedError, RpgError, STATUS_INVALID_DATE, STATUS_INVALID_NUMERIC, STATUS_SQRT_NEGATIVE, STATUS_STRING_RANGE, incompatibleTypes } from './errors';

// %INT et %DEC sur un texte : il doit être numérique, sinon RNX0105
// Grammaire IBM : blancs n'importe où, un signe en tête ou en queue, un seul séparateur décimal (. ou ,), un chiffre au moins
function numericText(value: any): number {
  if (typeof value === 'number') return checkDigits(value);
  const text = String(value).replace(/ /g, '');
  const m = text.match(/^([+-])?(\d*[.,]?\d*)([+-])?$/);
  if (!m || (m[1] && m[3]) || !/\d/.test(m[2])) throw new RpgError(STATUS_INVALID_NUMERIC, `Valeur non numérique '${value}' (RNX0105)`);
  const n = Number(m[2].replace(',', '.')) * (m[1] === '-' || m[3] === '-' ? -1 : 1);
  return checkDigits(n);
}

// Au-delà de 15 chiffres significatifs, la précision des décimaux IBM n'est pas simulée
function checkDigits(n: number): number {
  if (Math.abs(n) >= 1e15) throw new NotSupportedError('Valeur numérique de 15 chiffres ou plus');
  return n;
}

// %DEC tronque (%DECH arrondit) : troncature sur le texte, sans erreur binaire (1.15 donne 1.1 à 1 décimale)
function truncateDecimals(n: number, decimals: number): number {
  let text = Math.abs(n).toPrecision(15);
  if (/e/i.test(text)) text = Math.abs(n).toFixed(20);
  const [int, frac = ''] = text.split('.');
  const result = Number(decimals > 0 ? `${int}.${frac.slice(0, decimals)}` : int);
  return n < 0 && result !== 0 ? -result : result;   // jamais -0
}

// %INTH / %DECH : arrondi demi vers l'extérieur, calculé sur le texte décimal (1.005 donne 1.01 à 2 décimales)
function halfAdjust(n: number, decimals: number): number {
  let text = Math.abs(n).toPrecision(15);
  if (/e/i.test(text)) text = Math.abs(n).toFixed(20);
  const [int, frac = ''] = text.split('.');
  const padded = frac.padEnd(decimals + 1, '0');
  let digits = BigInt(int + padded.slice(0, decimals));
  if (padded[decimals] >= '5') digits += 1n;
  const str = digits.toString().padStart(decimals + 1, '0');
  const result = Number(decimals > 0 ? `${str.slice(0, -decimals)}.${str.slice(-decimals)}` : str);
  return n < 0 && result !== 0 ? -result : result;   // jamais -0
}

// %DEC / %DECH : contrôles communs de précision ; round choisit troncature ou arrondi
function toDecimal(name: string, value: any, precision: number | undefined, decimals: number | undefined, round: boolean): number {
  const num = numericText(value);
  // Précision demandée supérieure à 15 et texte de plus de 15 chiffres significatifs : non exact
  if (precision !== undefined && precision > 15 && typeof value === 'string' && value.replace(/\D/g, '').replace(/^0+/, '').length > 15) {
    throw new NotSupportedError(`${name} d'une valeur de plus de 15 chiffres`);
  }
  const result = decimals === undefined ? num : round ? halfAdjust(num, decimals) : truncateDecimals(num, decimals);
  // La partie entière doit tenir dans precision - decimals chiffres ; sinon le comportement IBM n'est pas vérifié
  if (precision !== undefined && String(Math.trunc(Math.abs(result))).replace(/^0$/, '').length > precision - (decimals ?? 0)) {
    throw new NotSupportedError(`${name} : valeur dont la partie entière dépasse la précision demandée`);
  }
  return result;
}

export interface BuiltinContext {
  status: number; // Pour %STATUS
  now(): Date;    // Pour %DATE(), %TIME(), %TIMESTAMP()
}

type Builtin = (ctx: BuiltinContext, ...args: any[]) => any;

// %DATE / %TIME / %TIMESTAMP : instant présent, conversion entre types, ou lecture d'un texte *ISO
// (les blancs de fin d'un char sont ignorés ; texte invalide : statut 00112)
function toDateTime(kind: DateTimeKind, ctx: BuiltinContext, value: any, format?: string): any {
  const name = `%${kind.toUpperCase()}`;
  if (value === undefined) return fromClock(kind, ctx.now());
  if (typeof value === 'string') {
    const parsed = parseFormatted(kind, value.trimEnd(), format);
    if (!parsed) throw new RpgError(STATUS_INVALID_DATE, `Valeur '${value.trimEnd()}' invalide pour ${name} (RNX0112)`);
    return parsed;
  }
  if (typeof value === 'number') {
    throw new Error(`${name} d'une valeur numérique : pas encore supporté par l'interpréteur`);
  }
  if (kindOf(value) === kind) return value;
  if (kind === 'date' && value instanceof RpgTimestamp) return value.date;
  if (kind === 'time' && value instanceof RpgTimestamp) return value.time;
  if (kind === 'timestamp' && value instanceof RpgDate) return new RpgTimestamp(value, new RpgTime(0, 0, 0), 0);
  throw incompatibleTypes(`${name}(${describeValue(value)})`);
}

// %YEARS(n) ... %MSECONDS(n) : durée entière, seulement utilisable à droite d'un + ou - avec une date
function duration(unit: DurationUnit, amount: any): RpgDuration {
  const name = `%${unit.toUpperCase()}`;
  if (typeof amount !== 'number') throw incompatibleTypes(`${name}(${describeValue(amount)})`);
  if (!Number.isInteger(amount)) {
    throw new Error(`${name} d'une valeur non entière (${amount}) : pas encore supporté par l'interpréteur`);
  }
  return new RpgDuration(unit, amount);
}

// %DIFF(a : b : unité) : unités entières de a - b ; l'unité arrive en minuscules ('*days')
function diff(a: any, b: any, unitName: string): number {
  if (!isDateTime(a) || !isDateTime(b)) throw incompatibleTypes(`%DIFF(${describeValue(a)} : ${describeValue(b)})`);
  const result = diffDateTime(a, b, unitFromName(unitName)!);
  if (typeof result === 'number') return result;
  const unit = unitName.toUpperCase();
  switch (result) {
    case 'unit': throw incompatibleTypes(`%DIFF de deux valeurs ${a.kind.toUpperCase()} en ${unit}`);
    case 'kind': throw new Error(`%DIFF entre ${a.kind.toUpperCase()} et ${b.kind.toUpperCase()} : pas encore supporté par l'interpréteur`);
    case '24h': throw new Error(`%DIFF d'une valeur 24.00.00 : pas encore supporté par l'interpréteur`);
    case 'seconds': throw new Error(`%DIFF de deux TIMESTAMP en ${unit} : pas encore supporté par l'interpréteur`);
    case 'precision': throw new Error(`%DIFF en ${unit} trop grand pour être exact : pas encore supporté par l'interpréteur`);
  }
}

// %SUBDT(valeur : unité) : composante numérique (année, mois, ..., microsecondes)
function subdtBuiltin(value: any, unitName: string): number {
  if (!isDateTime(value)) throw incompatibleTypes(`%SUBDT(${describeValue(value)})`);
  const result = subdt(value, unitFromName(unitName)!);
  if (result === 'unit') throw incompatibleTypes(`%SUBDT d'une valeur ${value.kind.toUpperCase()} en ${unitName.toUpperCase()}`);
  return result;
}

function fileBuiltin(name: string): Builtin {
  return () => { throw new Error(`${name} doit être évalué par l'interpréteur`); };
}

// Plage [start, start + length) d'une chaîne, contrôlée comme sur IBM i (statut 00100 sinon)
export function stringRange(name: string, str: string, start: number = 1, length?: number): [number, number] {
  const len = length ?? str.length - start + 1;
  if (!Number.isInteger(start) || start < 1 || start > str.length || len < 0 || start - 1 + len > str.length) {
    throw new RpgError(STATUS_STRING_RANGE, `${name} : position ${start} ou longueur ${len} hors de la chaîne`);
  }
  return [start - 1, start - 1 + len];
}

// %SCAN / %SCANR(motif : source {: début {: longueur}}) : la position rendue est celle de la chaîne entière
function scan(search: any, source: any, start: number | undefined, length: number | undefined, last: boolean): number {
  const str = String(source), what = String(search);
  let begin = 0, end = str.length;
  if (start !== undefined || length !== undefined) [begin, end] = stringRange(last ? '%SCANR' : '%SCAN', str, start, length);
  const pos = last ? str.slice(0, end).lastIndexOf(what) : str.indexOf(what, begin);
  return pos < begin || pos === -1 || pos + what.length > end ? 0 : pos + 1;
}

// %SPLIT(chaîne : séparateurs {: *ALLSEP}) : sans *ALLSEP, les séparateurs de tête, de queue et consécutifs sont ignorés
export function splitText(str: string, separators: string, allSep: boolean): string[] {
  if (str.length === 0) return [];
  if (separators.length === 0) return [str];
  const parts: string[] = [];
  let current = '';
  for (const c of str) {
    if (separators.includes(c)) { parts.push(current); current = ''; } else current += c;
  }
  parts.push(current);
  return allSep ? parts : parts.filter(part => part.length > 0);
}

// *NONE : séparateur vide de %CONCAT
export class NoSeparator {}

// %XLATE(from : to : chaîne {: début}) : un caractère répété dans from prend sa première correspondance ;
// les caractères de from au-delà de la longueur de to ne sont pas traduits
function xlate(from: any, to: any, source: any, start?: number): string {
  const str = String(source);
  const [begin] = stringRange('%XLATE', str, start);
  const map = new Map<string, string>();
  const f = String(from), t = String(to);
  for (let i = 0; i < Math.min(f.length, t.length); i++) {
    if (!map.has(f[i])) map.set(f[i], t[i]);
  }
  return str.slice(0, begin) + Array.from(str.slice(begin), c => map.get(c) ?? c).join('');
}

// %SCANRPL(cherché : remplacement : chaîne {: début {: longueur}}) : occurrences non chevauchantes, de gauche à droite
function scanrpl(scan: any, replacement: any, source: any, start?: number, length?: number): string {
  const str = String(source), s = String(scan);
  if (s.length === 0) throw new NotSupportedError('%SCANRPL avec une chaîne cherchée vide');
  const [begin, end] = stringRange('%SCANRPL', str, start, length);
  return str.slice(0, begin) + str.slice(begin, end).split(s).join(String(replacement)) + str.slice(end);
}

export const BUILTINS: { [name: string]: Builtin } = {
  '%status': ctx => ctx.status,
  '%xlate': (_, from: any, to: any, source: any, start?: number) => xlate(from, to, source, start),
  '%scanrpl': (_, scan: any, rpl: any, source: any, start?: number, length?: number) => scanrpl(scan, rpl, source, start, length),
  // %ERROR dépend de la dernière opération à extenseur (E) : l'interpréteur la traite lui-même
  '%error': fileBuiltin('%ERROR'),
  // %EOF, %FOUND, %EQUAL et %OPEN dépendent de l'état des fichiers : l'interpréteur les traite lui-même
  '%eof': fileBuiltin('%EOF'),
  '%found': fileBuiltin('%FOUND'),
  '%equal': fileBuiltin('%EQUAL'),
  '%open': fileBuiltin('%OPEN'),
  '%date': (ctx, value?: any, format?: string) => toDateTime('date', ctx, value, format),
  '%time': (ctx, value?: any, format?: string) => toDateTime('time', ctx, value, format),
  '%timestamp': (ctx, value?: any, format?: string) => toDateTime('timestamp', ctx, value, format),
  '%years': (_, n: any) => duration('years', n),
  '%months': (_, n: any) => duration('months', n),
  '%days': (_, n: any) => duration('days', n),
  '%hours': (_, n: any) => duration('hours', n),
  '%minutes': (_, n: any) => duration('minutes', n),
  '%seconds': (_, n: any) => duration('seconds', n),
  '%mseconds': (_, n: any) => duration('mseconds', n),
  '%diff': (_, a: any, b: any, unit: string) => diff(a, b, unit),
  '%subdt': (_, value: any, unit: string) => subdtBuiltin(value, unit),
  '%len': (_, str: any) => String(str).length,
  '%paddr': () => { throw new NotSupportedError('%PADDR hors évaluation'); }, // évalué dans interpreter/proc-pointers.ts
  '%addr': () => { throw new NotSupportedError('%ADDR hors évaluation'); }, // évalué dans interpreter/pointer-ops.ts
  '%alloc': (_, size: any) => allocate(size),
  '%realloc': (_, pointer: any, size: any) => reallocate(pointer, size),
  '%bitand': () => { throw new NotSupportedError('%BITAND hors évaluation'); }, // évalués dans interpreter/evaluate/bit-builtins.ts
  '%bitor': () => { throw new NotSupportedError('%BITOR hors évaluation'); },
  '%bitxor': () => { throw new NotSupportedError('%BITXOR hors évaluation'); },
  '%bitnot': () => { throw new NotSupportedError('%BITNOT hors évaluation'); },
  '%size': () => { throw new NotSupportedError('%SIZE hors évaluation'); }, // évalué dans interpreter/evaluate/type-builtins.ts
  '%parms': () => { throw new NotSupportedError('%PARMS hors évaluation'); },
  '%editw': () => { throw new NotSupportedError('%EDITW hors évaluation'); },
  '%hival': () => { throw new NotSupportedError('%HIVAL hors évaluation'); },
  '%loval': () => { throw new NotSupportedError('%LOVAL hors évaluation'); },
  '%elem': (_, count: number) => count, // le nombre d'éléments est lu sur le tableau par l'évaluation
  '%lookup': (_, index: number) => index, // la recherche est faite par l'évaluation (src/interpreter/array-ops.ts)
  '%trim': (_, str: any) => String(str).trim(),
  '%trimr': (_, str: any) => String(str).trimEnd(),
  '%triml': (_, str: any) => String(str).trimStart(),
  '%subst': (_, source: any, start: number, length?: number) => {
    const str = String(source);
    const [begin, end] = stringRange('%SUBST', str, start, length);
    return str.slice(begin, end);
  },
  '%int': (_, value: any) => Math.trunc(numericText(value)),
  '%dec': (_, value: any, precision?: number, decimals?: number) => toDecimal('%DEC', value, precision, decimals, false),
  '%dech': (_, value: any, precision: number, decimals: number) => toDecimal('%DECH', value, precision, decimals, true),
  '%inth': (_, value: any) => halfAdjust(numericText(value), 0),
  '%char': (_, value: any) => String(value),
  '%float': (_, value: any) => typeof value === 'number' ? checkFloat(value) : floatFromText(value),
  '%editflt': () => { throw new NotSupportedError('%EDITFLT hors évaluation'); }, // évalué dans interpreter/evaluate/float-builtins.ts
  // %EDITC a besoin du type déclaré : évalué dans interpreter/evaluate/evaluate.ts
  '%editc': () => { throw new NotSupportedError('%EDITC hors évaluation'); },
  '%scan': (_, search: any, source: any, start?: number, length?: number) => scan(search, source, start, length, false),
  '%scanr': (_, search: any, source: any, start?: number, length?: number) => scan(search, source, start, length, true),
  '%concat': (_, separator: any, ...parts: any[]) => parts.map(String).join(separator instanceof NoSeparator ? '' : String(separator)),
  '%sqrt': (_, value: number) => {
    if (value < 0) throw new RpgError(STATUS_SQRT_NEGATIVE, "%SQRT : racine carrée d'un nombre négatif");
    return Math.sqrt(value);
  },
  '%decpos': () => { throw new NotSupportedError('%DECPOS hors évaluation'); }, // évalué dans interpreter/evaluate/string-builtins.ts
  '%split': () => { throw new NotSupportedError('%SPLIT hors FOR-EACH et affectation de tableau'); }, // évalué dans interpreter/temp-array.ts
  '%list': () => { throw new NotSupportedError('%LIST hors FOR-EACH et affectation de tableau'); },
  '%range': () => { throw new NotSupportedError("%RANGE ne s'emploie qu'après l'opérateur IN"); },
  '%upper': (_, str: any) => String(str).toUpperCase(),
  '%lower': (_, str: any) => String(str).toLowerCase(),
  '%replace': (_, newStr: any, source: any, start: number, length?: number) => {
    const str = String(source);
    const startPos = start - 1;
    const len = length !== undefined ? length : String(newStr).length;
    return str.substr(0, startPos) + String(newStr) + str.substr(startPos + len);
  },
  '%check': (_, comparator: any, base: any, start: number = 1) => {
    const comp = String(comparator);
    const baseStr = String(base);
    for (let i = start - 1; i < baseStr.length; i++) {
      if (comp.indexOf(baseStr[i]) === -1) return i + 1;
    }
    return 0;
  },
  '%checkr': (_, comparator: any, base: any, start?: number) => {
    const comp = String(comparator), str = String(base);
    const from = start ?? str.length;
    if (start !== undefined) stringRange('%CHECKR', str, start, 1);
    for (let i = from - 1; i >= 0; i--) {
      if (comp.indexOf(str[i]) === -1) return i + 1;
    }
    return 0;
  },
  '%abs': (_, value: number) => Math.abs(value),
  '%max': (_, ...values: number[]) => Math.max(...values),
  '%min': (_, ...values: number[]) => Math.min(...values),
  '%rem': (_, dividend: number, divisor: number) => dividend % divisor,
  '%div': (_, dividend: number, divisor: number) => Math.floor(dividend / divisor),
};

export function isSupportedBuiltin(name: string): boolean {
  return Object.prototype.hasOwnProperty.call(BUILTINS, name.toLowerCase());
}
