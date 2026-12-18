// Évaluateur d'expressions SQL (AST de expression.ts) : logique ternaire, fonctions scalaires Db2 for i.
// Une valeur est une chaîne, un nombre, un booléen (prédicat) ou null (NULL / inconnu).
import { NotSupportedError } from '../errors';
import type { DateTimeValue } from '../datetime';
import { toDateTime } from './datetime-value';
import { dateFunction } from './datetime-functions';
import { isTemporal, temporalArithmetic } from './datetime-arithmetic';
import { LabeledDuration } from './datetime-arithmetic';
import type { TimestampDuration } from './datetime-arithmetic';
import { encodeNumber } from '../num-codec';
import type { SqlExpr, CallExpr, Subquery } from './expression';
import { getHostVariable } from './support';
import { SqlError } from './types';
import type { HostVariables } from './types';
import { compare, likeMatches } from './compare';
import { stringFunction, padFixed } from './string-functions';
import { extraStringFunction } from './string-functions-extra';
import { typeOf, lengthOf, INT32_MIN, INT32_MAX } from './expr-type';
import { conversionFunction } from './conversion';
import { numericFunction } from './numeric-functions';
import { mathFunction } from './math-functions';
import { compareRows, rowIn } from './row-compare';
import { decimalDivide } from './decimal';

export type SqlValue = string | number | boolean | DateTimeValue | TimestampDuration | null;
type Ev = (e: SqlExpr) => SqlValue;

const isNull = (v: any): v is null | undefined => v === null || v === undefined;

// 15 chiffres significatifs, comme les décimaux : 0.1 + 0.2 ne laisse pas de résidu binaire
const exact = (n: number) => {
  if (Math.abs(n) >= 1e15) throw new NotSupportedError('Résultat de calcul SQL de 15 chiffres ou plus');
  return Number(n.toPrecision(15));
};

const numeric = (v: SqlValue): number | null => {
  if (v === null) return null;
  if (typeof v === 'number') return v;
  throw new NotSupportedError('Chaîne ou booléen dans un calcul SQL');
};

const text = (v: SqlValue, what: string): string | null => {
  if (v === null) return null;
  if (typeof v === 'string') return v;
  throw new NotSupportedError(`${what} sur une valeur non alphanumérique`);
};

// Un prédicat vaut true, false ou null (inconnu)
const truth = (v: SqlValue): boolean | null => {
  if (v === null) return null;
  if (typeof v === 'boolean') return v;
  throw new NotSupportedError('Valeur non booléenne utilisée comme condition SQL');
};

const and = (a: boolean | null, b: boolean | null) => (a === false || b === false ? false : a === null || b === null ? null : true);
const or = (a: boolean | null, b: boolean | null) => (a === true || b === true ? true : a === null || b === null ? null : false);

const arity = (call: CallExpr, min: number, max: number) => {
  if (call.args.length < min || call.args.length > max) {
    throw new SqlError(`Nombre d'arguments invalide pour ${call.name}`, -170, '42605');
  }
};

export function evaluateExpression(expr: SqlExpr, row: any, hostVars: HostVariables): SqlValue {
  const ev: Ev = e => evaluateExpression(e, row, hostVars);
  switch (expr.kind) {
    case 'literal': return expr.value;
    case 'column': {
      const key = Object.keys(row).find(k => k.toUpperCase() === expr.name);
      const v = key === undefined ? null : row[key];
      if (v === undefined || v === null) return null;
      return expr.dateKind && typeof v === 'string' ? toDateTime(expr.dateKind, v) : v;
    }
    case 'host': return getHostVariable(expr.name, hostVars);
    case 'unary': {
      const v = numeric(ev(expr.operand));
      return v === null ? null : expr.op === '-' ? -v : v;
    }
    case 'not': {
      const v = truth(ev(expr.operand));
      return v === null ? null : !v;
    }
    case 'binary': return binary(expr.op, expr.left, expr.right, ev);
    case 'isNull': return isNull(ev(expr.operand)) !== expr.negated;
    case 'truthTest': return (truth(ev(expr.operand)) === expr.value) !== expr.negated;
    case 'distinct': {
      const a = ev(expr.left);
      const b = ev(expr.right);
      const same = isNull(a) || isNull(b) ? isNull(a) && isNull(b) : compare(a, '=', b);
      return same === expr.negated;
    }
    case 'like': {
      const value = ev(expr.operand);
      const pattern = ev(expr.pattern);
      const escape = expr.escape ? ev(expr.escape) : undefined;
      if (isNull(value) || isNull(pattern) || escape === null) return null;
      return likeMatches(String(value).trimEnd(), String(pattern), escape === undefined ? undefined : String(escape)) !== expr.negated;
    }
    case 'in': {
      const value = ev(expr.operand);
      const items = expr.sub ? resolved(expr.sub, row) : expr.list.map(ev);
      if (items.length === 0 && expr.sub) return expr.negated;   // ensemble vide : IN est faux même pour NULL
      if (isNull(value)) return null;
      // x IN (...) vaut « = ANY » ; NOT IN en est la négation ternaire
      let unknown = false;
      let found = false;
      for (const item of items) {
        if (isNull(item)) unknown = true;
        else if (compare(value, '=', item)) { found = true; break; }
      }
      return found ? !expr.negated : unknown ? null : expr.negated;
    }
    case 'labeled': throw new NotSupportedError('Durée étiquetée en dehors d\'une addition ou d\'une soustraction');
    case 'row': throw new NotSupportedError('Valeur de ligne en dehors d\'une comparaison ou d\'un IN');
    case 'rowCompare': return compareRows(expr.op, expr.left.map(ev), expr.right.map(ev));
    case 'rowIn': return rowIn(expr.items.map(ev), expr.sub ? resolved(expr.sub, row) as any : expr.rows.map(r => r.map(ev)), expr.negated);
    case 'between': {
      const value = ev(expr.operand);
      const low = ev(expr.low);
      const high = ev(expr.high);
      const ge = isNull(value) || isNull(low) ? null : compare(value, '>=', low);
      const le = isNull(value) || isNull(high) ? null : compare(value, '<=', high);
      const result = and(ge, le);
      return result === null ? null : result !== expr.negated;
    }
    case 'call': {
      const dated = dateFunction(expr, ev, hostVars);   // null : NULL en argument ; undefined : autre fonction
      return dated !== undefined ? dated : callFunction(expr, ev);
    }
    case 'subquery': return resolved(expr.sub, row)[0] ?? null;
    case 'exists': return resolved(expr.sub, row).length > 0;
    case 'quantified': return quantified(expr.op, expr.quant, ev(expr.left), resolved(expr.sub, row));
    case 'case': {
      // Les WHEN sont évalués dans l'ordre ; seule la branche retenue est évaluée, NULL sans ELSE
      const operand = expr.operand ? ev(expr.operand) : undefined;
      for (const { when, then } of expr.whens) {
        const w = ev(when);
        const hit = operand === undefined ? truth(w) === true : !isNull(operand) && !isNull(w) && compare(operand, '=', w);
        if (hit) return ev(then);
      }
      return expr.else ? ev(expr.else) : null;
    }
  }
}

// Valeurs d'une sous-requête, calculées avant le balayage des lignes (subquery.ts)
function resolved(sub: Subquery, row: any): SqlValue[] {
  if (sub.bind) return sub.bind(row);
  if (!sub.values) throw new Error(`Sous-requête non résolue : ${sub.sql}`);
  return sub.values;
}

// x op ANY|SOME (...) : vrai si une comparaison l'est ; x op ALL (...) : vrai si toutes le sont (ensemble vide : ANY faux, ALL vrai)
function quantified(op: string, quant: 'ANY' | 'ALL', left: SqlValue, values: SqlValue[]): SqlValue {
  let unknown = false;
  for (const item of values) {
    if (isNull(left) || isNull(item)) { unknown = true; continue; }
    const hit = compare(left, op, item);
    if (quant === 'ANY' && hit) return true;
    if (quant === 'ALL' && !hit) return false;
  }
  return unknown ? null : quant === 'ALL';
}

function binary(op: string, leftExpr: SqlExpr, rightExpr: SqlExpr, ev: Ev): SqlValue {
  const expr: SqlExpr = { kind: 'binary', op, left: leftExpr, right: rightExpr };
  if (op === 'and' || op === 'or') {
    const left = truth(ev(leftExpr));
    // Court-circuit : false AND x vaut false, true OR x vaut true, sans évaluer x
    if (op === 'and' && left === false) return false;
    if (op === 'or' && left === true) return true;
    const right = truth(ev(rightExpr));
    return op === 'and' ? and(left, right) : or(left, right);
  }
  // Durée étiquetée (2 MONTHS) : seulement opérande d'un + ou -
  const operand = (e: SqlExpr): SqlValue | LabeledDuration => {
    if (e.kind !== 'labeled') return ev(e);
    const amount = numeric(ev(e.operand));
    return amount === null ? null : new LabeledDuration(e.unit, amount);
  };
  const left: any = operand(leftExpr);
  const right: any = operand(rightExpr);
  if (op === '||') {
    const a = text(left, 'Concaténation');
    const b = text(right, 'Concaténation');
    return a === null || b === null ? null : padFixed(a, typeOf(leftExpr)) + padFixed(b, typeOf(rightExpr));
  }
  if (['=', '<>', '!=', '<', '>', '<=', '>='].includes(op)) {
    return isNull(left) || isNull(right) ? null : compare(left, op, right);
  }
  if (isTemporal(left) || isTemporal(right)) return temporalArithmetic(op, left, right);
  const a = numeric(left);
  const b = numeric(right);
  if (a === null || b === null) return null;
  const type = typeOf(expr);
  if (op === '/') {
    // Précision et échelle du quotient selon les types des opérandes (expr-type.ts) ; type inconnu : refusé
    if (!type) throw new NotSupportedError('Division dans une expression SQL dont un opérande est de type inconnu');
    if (b === 0) throw new SqlError('Division par zéro', -801, '22012');
    if (type.kind === 'int') return Math.trunc(a / b);
    if (type.kind !== 'dec') return a / b;
    const quotient = decimalDivide(a, b, type.s);
    if (quotient === undefined) throw new NotSupportedError('Division décimale dont le quotient dépasse 15 chiffres significatifs');
    return quotient;
  }
  const result = exact(op === '+' ? a + b : op === '-' ? a - b : a * b);
  if (type?.kind === 'int' && type.bits === 32 && (result < INT32_MIN || result > INT32_MAX)) throw new SqlError('Dépassement de capacité d\'un calcul entier', -802, '22003');
  return result;
}

function callFunction(call: CallExpr, ev: Ev): SqlValue {
  const name = call.name;
  if (name === 'COALESCE' || name === 'VALUE' || name === 'IFNULL' || name === 'NVL') {
    arity(call, 2, name === 'IFNULL' || name === 'NVL' ? 2 : Infinity);
    for (const arg of call.args) {
      const v = ev(arg);
      if (v !== null) return v;
    }
    return null;
  }
  if (name === 'TRIM') return trim(call, ev);
  const args = call.args.map(ev);
  switch (name) {
    case 'UPPER': case 'UCASE':
      arity(call, 1, 1);
      return text(args[0], name)?.toUpperCase() ?? null;
    case 'LOWER': case 'LCASE':
      arity(call, 1, 1);
      return text(args[0], name)?.toLowerCase() ?? null;
    case 'LTRIM': case 'RTRIM': {
      arity(call, 1, 1);
      const s = text(args[0], name);
      return s === null ? null : name === 'LTRIM' ? s.replace(/^ +/, '') : s.replace(/ +$/, '');
    }
    case 'LENGTH': {
      // CHAR(n) fixe : n, blancs de bourrage compris (type posé par length.ts ou déduit de l'expression) ; nombre typé : octets
      arity(call, 1, 1);
      if (args[0] === null) return null;
      const length = typeof args[0] === 'boolean' || typeof args[0] === 'object' ? undefined : lengthOf(args[0], typeOf(call.args[0]));
      if (length === undefined) throw new NotSupportedError('LENGTH sur une valeur de type inconnu');
      return length;
    }
    case 'SUBSTR': return substr(call, args);
    case 'LEFT': case 'RIGHT': case 'CONCAT': case 'REPLACE': case 'POSSTR': case 'LOCATE': case 'SUBSTRING': case 'REPEAT': case 'SPACE':
      return stringFunction(name, args, { text, numeric, arity: (min, max) => arity(call, min, max), types: call.args.map(typeOf), isLiteral: i => call.args[i]?.kind === 'literal' });
    case 'LPAD': case 'RPAD': case 'ASCII': case 'CHR': case 'CHAR_LENGTH': case 'CHARACTER_LENGTH': case 'INSTR': case 'LOCATE_IN_STRING': case 'POSITION': case 'OVERLAY':
    case 'TRANSLATE': case 'SOUNDEX': case 'DIFFERENCE':
      return extraStringFunction(name, args, { text, numeric, arity: (min, max) => arity(call, min, max), types: call.args.map(typeOf), isLiteral: i => call.args[i]?.kind === 'literal' });
    case 'SIGN': case 'CEIL': case 'CEILING': case 'FLOOR': case 'ROUND': case 'TRUNCATE': case 'TRUNC': case 'POWER': case 'POW': case 'SQRT': case 'MOD':
      return numericFunction(call, args, { numeric, arity: (min, max) => arity(call, min, max) });
    case 'LN': case 'EXP': case 'LOG10': case 'ANTILOG': case 'PI': case 'SIN': case 'COS': case 'TAN': case 'COT': case 'ASIN': case 'ACOS': case 'ATAN': case 'ATAN2':
    case 'SINH': case 'COSH': case 'TANH': case 'ATANH': case 'DEGREES': case 'RADIANS': case 'RAND': case 'RANDOM': case 'GREATEST': case 'LEAST':
      return mathFunction(name, args, { numeric, arity: (min, max) => arity(call, min, max) });
    case 'CAST': case 'SMALLINT': case 'INTEGER': case 'INT': case 'BIGINT': case 'DEC': case 'DECIMAL': case 'DOUBLE': case 'FLOAT': case 'DIGITS': case 'CHAR': case 'VARCHAR':
      return conversionFunction(call, args, (min, max) => arity(call, min, max));
    case 'NULLIF':
      // Si e1 = e2 est inconnu (un argument nul), CASE le tient pour faux : e1 est renvoyé
      arity(call, 2, 2);
      return !isNull(args[0]) && !isNull(args[1]) && compare(args[0], '=', args[1]) ? null : args[0];
    case 'ABS': case 'ABSVAL': {
      arity(call, 1, 1);
      if (typeof args[0] === 'string') throw new NotSupportedError('Fonction SQL ' + name + ' d\'une chaîne (conversion en flottant double précision non simulée)');
      const n = numeric(args[0]);
      return n === null ? null : Math.abs(n);
    }
    case 'HEX':
      // Octets de la représentation RPG de la variable hôte (num-codec.ts) ; un texte n'est pas en EBCDIC ici : CHAR, VARCHAR, littéral, colonne refusés
      arity(call, 1, 1);
      if (!call.hexType) throw new NotSupportedError('Fonction SQL HEX d\'autre chose qu\'une variable hôte packed, zoned, int ou uns (le texte n\'est pas en EBCDIC dans l\'interpréteur : octets différents d\'IBM i)');
      return args[0] === null ? null : [...encodeNumber(Number(args[0]), call.hexType)].map(c => c.charCodeAt(0).toString(16).padStart(2, '0')).join('').toUpperCase();
    default: throw new NotSupportedError(`Fonction SQL ${name}`);
  }
}

function trim(call: CallExpr, ev: Ev): SqlValue {
  const s = text(ev(call.args[0]), 'TRIM');
  const c = call.trimChar ? text(ev(call.trimChar), 'TRIM') : ' ';
  if (s === null || c === null) return null;
  if (c.length !== 1) throw new SqlError('TRIM : le caractère à supprimer doit être unique', -171, '42815');
  let start = 0;
  let end = s.length;
  const mode = call.trimMode ?? 'BOTH';
  if (mode !== 'TRAILING') while (start < end && s[start] === c) start++;
  if (mode !== 'LEADING') while (end > start && s[end - 1] === c) end--;
  return s.slice(start, end);
}

function substr(call: CallExpr, args: SqlValue[]): SqlValue {
  arity(call, 2, 3);
  const s = text(args[0], 'SUBSTR');
  const pos = numeric(args[1]);
  const len = args.length > 2 ? numeric(args[2]) : undefined;
  if (s === null || pos === null || len === null) return null;
  const end = len === undefined ? s.length : pos + len - 1;
  // Contrairement à SUBSTRING, SUBSTR refuse toute portion hors de la chaîne ; avec une longueur 0, la position peut valoir longueur + 1
  const maxPos = len === 0 ? s.length + 1 : s.length;
  if (pos < 1 || pos > maxPos || (len !== undefined && len < 0) || end > s.length) {
    throw new SqlError('SUBSTR : position ou longueur hors de la chaîne', -138, '22011');
  }
  return s.slice(pos - 1, end);
}
