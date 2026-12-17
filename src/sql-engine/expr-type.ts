// Types SQL des expressions arithmétiques (réf. Db2 for i SQL : opérateurs arithmétiques, constantes, MOD, ROUND, SIGN, CEILING…).
// L'évaluateur ne voit que des valeurs JS : le type d'un opérande est posé sur les feuilles (colonne, variable hôte) avant l'évaluation
// (annotateLengths) ou déduit du texte du littéral. Un type absent est « inconnu » : aucune règle de type n'est alors appliquée.
import type { DataTypeNode } from '../types';
import type { SqlExpr, CallExpr } from './expression';

// Entier binaire (16 bits SMALLINT, 32 INTEGER, 64 BIGINT ; digits : nombre de chiffres d'une constante), décimal, flottant double précision
export type SqlType =
  | { kind: 'int'; bits: 16 | 32 | 64; digits?: number }
  | { kind: 'dec'; p: number; s: number }
  | { kind: 'double' }
  | { kind: 'char'; n: number; varying: boolean };   // CHAR(n) / VARCHAR(n) : seulement issu d'un CAST ou de CHAR/DIGITS

export const INT32_MIN = -2147483648;
export const INT32_MAX = 2147483647;

// Type SQL d'une colonne ou d'une variable hôte déclarée (SMALLINT = int(5), INTEGER = int(10), BIGINT = int(20), DECIMAL/NUMERIC = packed/zoned)
export function declaredType(type: DataTypeNode | undefined): SqlType | undefined {
  if (type?.typeName === 'int') {
    return type.length === 5 ? { kind: 'int', bits: 16 } : type.length === 10 ? { kind: 'int', bits: 32 } : type.length === 20 ? { kind: 'int', bits: 64 } : undefined;
  }
  if ((type?.typeName === 'packed' || type?.typeName === 'zoned') && type.length !== undefined) return { kind: 'dec', p: type.length, s: type.decimals ?? 0 };
  if ((type?.typeName === 'char' || type?.typeName === 'varchar') && type.length !== undefined) return { kind: 'char', n: type.length, varying: type.typeName === 'varchar' };
  return type?.typeName === 'float' ? { kind: 'double' } : undefined;
}

// Constante entière : INTEGER si elle tient dans un entier large, sinon BIGINT ; constante décimale (avec point) : précision = tous ses chiffres.
// Au-delà de 15 chiffres, la valeur JS n'est plus exacte : type inconnu
export function literalType(expr: Extract<SqlExpr, { kind: 'literal' }>): SqlType | undefined {
  const text = expr.numText;
  if (typeof expr.value === 'string') return expr.value === '' ? undefined : { kind: 'char', n: expr.value.length, varying: false };
  if (typeof expr.value !== 'number' || text === undefined) return undefined;
  const digits = text.replace('.', '').length;
  if (digits > 15) return undefined;
  if (!text.includes('.')) return expr.value <= INT32_MAX ? { kind: 'int', bits: 32, digits } : { kind: 'int', bits: 64, digits };
  return { kind: 'dec', p: digits, s: text.length - text.indexOf('.') - 1 };
}

export function typeOf(expr: SqlExpr): SqlType | undefined {
  switch (expr.kind) {
    case 'literal': return literalType(expr);
    case 'column': case 'host': return expr.sqlType;
    // SMALLINT devient INTEGER sous un signe moins
    case 'unary': { const t = typeOf(expr.operand); return t?.kind === 'int' && expr.op === '-' && t.bits === 16 ? { kind: 'int', bits: 32 } : t; }
    case 'binary': return expr.op === '||' ? concatType(typeOf(expr.left), typeOf(expr.right)) : expr.op === '+' || expr.op === '-' || expr.op === '*' || expr.op === '/' ? arithmeticType(expr.op, typeOf(expr.left), typeOf(expr.right)) : undefined;
    case 'call': return callType(expr);
    default: return undefined;
  }
}

// Deux entiers : calcul binaire, résultat INTEGER (BIGINT si un opérande l'est)
export function integerResult(a: { bits: number }, b: { bits: number }): SqlType {
  return { kind: 'int', bits: a.bits === 64 || b.bits === 64 ? 64 : 32 };
}

// Un entier converti en décimal : précision 5 / 11 / 19 (colonne, variable) ou nombre de chiffres (constante)
function asDecimal(t: Extract<SqlType, { kind: 'int' | 'dec' }>): { p: number; s: number } {
  return t.kind === 'dec' ? t : { p: t.digits ?? (t.bits === 16 ? 5 : t.bits === 32 ? 11 : 19), s: 0 };
}

const maxPrecision = (a: { p: number }, b: { p: number }) => (a.p > 31 || b.p > 31 ? 63 : 31);

// Formules du décimal (mp = 31 ou 63, ms = 31, mds = 0) ; un opérande flottant : double ; un type inconnu : inconnu
function arithmeticType(op: string, a: SqlType | undefined, b: SqlType | undefined): SqlType | undefined {
  if (!a || !b || a.kind === 'char' || b.kind === 'char') return undefined;
  if (a.kind === 'double' || b.kind === 'double') return { kind: 'double' };
  if (a.kind === 'int' && b.kind === 'int') return integerResult(a, b);
  const x = asDecimal(a);
  const y = asDecimal(b);
  const mp = maxPrecision(x, y);
  if (op === '*') return { kind: 'dec', p: Math.min(mp, x.p + y.p), s: Math.min(31, x.s + y.s) };
  if (op === '/') {
    const whole = x.p - x.s + y.s;
    const s = Math.max(0, Math.min(31, mp - whole));
    return { kind: 'dec', p: whole + s, s };
  }
  const s = Math.max(x.s, y.s);
  return { kind: 'dec', p: Math.min(mp, Math.max(x.p - x.s, y.p - y.s) + s + 1), s };
}

// Type du résultat des fonctions numériques (même type que l'argument, sauf précisions de la référence)
function callType(call: CallExpr): SqlType | undefined {
  const [a, b] = call.args.map(typeOf);
  switch (call.name) {
    case 'POWER': case 'POW': case 'SQRT': return { kind: 'double' };
    case 'LN': case 'EXP': case 'LOG10': case 'ANTILOG': case 'PI': case 'SIN': case 'COS': case 'TAN': case 'COT': case 'ASIN': case 'ACOS': case 'ATAN': case 'ATAN2':
    case 'SINH': case 'COSH': case 'TANH': case 'ATANH': case 'DEGREES': case 'RADIANS': case 'RAND': case 'RANDOM': return { kind: 'double' };
    case 'GREATEST': case 'LEAST': { const ts = call.args.map(typeOf); return ts.every(t => t && JSON.stringify(t) === JSON.stringify(ts[0])) ? ts[0] : undefined; }
    case 'LEFT': case 'RIGHT': return a?.kind === 'char' ? { kind: 'char', n: a.n, varying: true } : undefined;
    case 'CONCAT': return concatType(a, b);
    case 'REPEAT': {
      const times = call.args[1];
      return { kind: 'char', n: a?.kind === 'char' && times?.kind === 'literal' && typeof times.value === 'number' ? Math.min(a.n * times.value, 32740) : 4000, varying: true };
    }
    case 'ASCII': case 'CHAR_LENGTH': case 'CHARACTER_LENGTH': case 'INSTR': case 'LOCATE_IN_STRING': case 'POSITION': case 'DIFFERENCE': return { kind: 'int', bits: 32 };
    case 'CHR': return { kind: 'char', n: 1, varying: false };
    case 'SOUNDEX': return { kind: 'char', n: 4, varying: false };
    case 'TRANSLATE': return a;
    case 'LPAD': case 'RPAD': {
      const length = call.args[1];
      if (length?.kind === 'literal' && typeof length.value === 'number') return { kind: 'char', n: Math.max(length.value, 1), varying: true };
      return a?.kind === 'char' ? { kind: 'char', n: Math.min(a.n + 100, 32740), varying: true } : undefined;
    }
    case 'OVERLAY': return a?.kind === 'char' && b?.kind === 'char' ? { kind: 'char', n: Math.min(a.n + b.n, 32740), varying: true } : undefined;
    case 'SPACE': return { kind: 'char', n: call.args[0]?.kind === 'literal' && typeof call.args[0].value === 'number' ? call.args[0].value : 4000, varying: true };
    case 'CAST': case 'SMALLINT': case 'INTEGER': case 'INT': case 'BIGINT': case 'DOUBLE': case 'FLOAT': case 'DEC': case 'DECIMAL': return conversionType(call, a);
    case 'CHAR': case 'DIGITS': return a ? { kind: 'char', n: numberCharLength(call.name, a) ?? 0, varying: false } : undefined;
    case 'ABS': case 'ABSVAL': return a?.kind === 'int' && a.bits === 16 ? { kind: 'int', bits: 32 } : a;
    case 'CEIL': case 'CEILING': case 'FLOOR': return a?.kind === 'dec' ? { kind: 'dec', p: a.p, s: 0 } : a;
    case 'TRUNCATE': case 'TRUNC': return a;
    // Précision + 1 pour un décimal dont la précision n'est pas au maximum (ROUND) ou dont l'échelle égale la précision (SIGN)
    case 'ROUND': return a?.kind === 'dec' && a.p < (a.p > 31 ? 63 : 31) ? { kind: 'dec', p: a.p + 1, s: a.s } : a;
    case 'SIGN': return a?.kind === 'dec' && a.s === a.p ? (a.p < (a.p > 31 ? 63 : 31) ? { kind: 'dec', p: a.p + 1, s: a.s } : { kind: 'dec', p: a.p, s: a.s - 1 }) : a;
    case 'MOD': {
      if (!a || !b) return undefined;
      if (a.kind === 'char' || b.kind === 'char') return undefined;
      if (a.kind === 'double' || b.kind === 'double') return { kind: 'double' };
      if (a.kind === 'int' && b.kind === 'int') return integerResult(a, b);
      if (a.kind === 'int') return b;
      if (b.kind === 'int') return a;
      const s = Math.max(a.s, b.s);
      return { kind: 'dec', p: Math.min(a.p - a.s, b.p - b.s) + s, s };
    }
    default: return undefined;
  }
}

// Type visé par CAST et par les fonctions de conversion ; DEC(x[, p[, s]]) exige des constantes entières, précision par défaut selon la source
// (5/11/19 pour un entier, 15 sinon, réf. DECIMAL) ; undefined : type indéterminable
export function conversionType(call: CallExpr, source: SqlType | undefined): SqlType | undefined {
  switch (call.name) {
    case 'CAST': return call.castType;
    case 'SMALLINT': return { kind: 'int', bits: 16 };
    case 'INTEGER': case 'INT': return { kind: 'int', bits: 32 };
    case 'BIGINT': return { kind: 'int', bits: 64 };
    case 'DOUBLE': case 'FLOAT': return { kind: 'double' };
    default: {
      const [, pArg, sArg] = call.args;
      const constant = (e: SqlExpr | undefined) => (e?.kind === 'literal' && typeof e.value === 'number' && Number.isInteger(e.value) ? e.value : undefined);
      const first = call.args[0];
      const isString = source?.kind === 'char' || (first?.kind === 'literal' && typeof first.value === 'string');
      const fallback = source?.kind === 'int' ? (source.bits === 16 ? 5 : source.bits === 32 ? 11 : 19) : source || isString ? 15 : undefined;
      const p = pArg ? constant(pArg) : fallback;
      const s = sArg ? constant(sArg) : 0;
      return p === undefined || s === undefined || p < 1 || p > 63 || s > p ? undefined : { kind: 'dec', p, s };
    }
  }
}

// Longueur du résultat de CHAR (entier : 6/11/20, décimal : 2+p) ou de DIGITS (entier : 5/10/19, décimal : p) ; undefined : argument non numérique exact
export function numberCharLength(name: string, t: SqlType): number | undefined {
  const digits = name === 'DIGITS';
  if (t.kind === 'int') return t.bits === 16 ? (digits ? 5 : 6) : t.bits === 32 ? (digits ? 10 : 11) : digits ? 19 : 20;
  return t.kind === 'dec' ? t.p + (digits ? 0 : 2) : undefined;
}

// Concaténation de deux chaînes typées : CHAR(x) || CHAR(y) = CHAR(min(x+y, 32765)), VARCHAR dès qu'un opérande est variable (min(x+y, 32740))
export function concatType(a: SqlType | undefined, b: SqlType | undefined): SqlType | undefined {
  if (a?.kind !== 'char' || b?.kind !== 'char') return undefined;
  const varying = a.varying || b.varying;
  return { kind: 'char', n: Math.min(a.n + b.n, varying ? 32740 : 32765), varying };
}

// Longueur d'une valeur (LENGTH) : CHAR(n) fixe vaut n, blancs de bourrage compris ; chaîne variable ou de type inconnu : longueur réelle ;
// nombre typé : octets de stockage (2/4/8 pour un entier, p/2 + 1 pour un décimal, 8 pour un flottant)
export function lengthOf(value: string | number, type: SqlType | undefined): number | undefined {
  if (typeof value === 'string') return type?.kind === 'char' && !type.varying ? type.n : value.length;
  if (type?.kind === 'int') return type.bits / 8;
  if (type?.kind === 'dec') return Math.floor(type.p / 2) + 1;
  return type?.kind === 'double' ? 8 : undefined;
}
