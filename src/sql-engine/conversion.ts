// Conversions CAST, INTEGER, SMALLINT, BIGINT, DEC, DOUBLE, FLOAT, DIGITS, CHAR, VARCHAR (réf. Db2 for i SQL : CAST specification,
// assignations numériques, DIGITS, CHAR). Nombre exact vers entier ou décimal : partie fractionnaire tronquée, perte d'un chiffre entier = -802.
// Ce qui n'est pas documenté (CAST d'un nombre en CHAR, flottant en CHAR, troncature de caractères non blancs, chaîne de plus de 15 chiffres) est refusé.
import { isDateTime } from '../datetime';
import { TimestampDuration } from './datetime-arithmetic';
import { charOfDateTime } from './datetime-format';
import { NotSupportedError } from '../errors';
import { roundTo } from './decimal';
import { conversionType, numberCharLength, typeOf, type SqlType } from './expr-type';
import type { CallExpr } from './expression';
import type { SqlValue } from './evaluate';
import { SqlError } from './types';

const overflow = () => new SqlError('Dépassement de capacité lors de la conversion', -802, '22003');

// Chaîne → nombre : blancs de tête et de fin ignorés, forme d'une constante numérique exigée (sinon -420)
function stringToNumber(s: string): number {
  const t = s.trim();
  if (!/^[+-]?(\d+\.?\d*|\.\d+)(E[+-]?\d+)?$/i.test(t)) throw new SqlError('Représentation numérique non valide', -420, '22018');
  if (t.replace(/E.*$/i, '').replace(/\D/g, '').replace(/^0+/, '').length > 15) throw new NotSupportedError('Conversion d\'une chaîne de plus de 15 chiffres significatifs en nombre');
  return Number(t);
}

function toNumber(v: Exclude<SqlValue, null>): number {
  if (typeof v === 'number') return v;
  if (typeof v === 'string') return stringToNumber(v);
  throw new NotSupportedError('Conversion d\'un booléen en nombre');
}

function toNumeric(v: Exclude<SqlValue, null>, target: Extract<SqlType, { kind: 'int' | 'dec' | 'double' }>): number {
  const n = toNumber(v);
  if (target.kind === 'double') return n;
  if (target.kind === 'int') {
    const r = roundTo(n, 0, 'trunc') || 0;
    const limit = target.bits === 16 ? 2 ** 15 : target.bits === 32 ? 2 ** 31 : 2 ** 63;
    if (r >= limit || r < -limit) throw overflow();
    return r;
  }
  const r = roundTo(n, target.s, 'trunc') || 0;
  if (Math.abs(r) >= 10 ** (target.p - target.s)) throw overflow();
  return r;
}

function toChar(value: Exclude<SqlValue, null>, target: Extract<SqlType, { kind: 'char' }>): string {
  const v = isDateTime(value) ? charOfDateTime(value) : value;
  if (typeof v !== 'string') throw new NotSupportedError('CAST d\'un nombre en CHAR ou VARCHAR (utiliser la fonction CHAR)');
  if (v.length > target.n && v.slice(target.n).trim() !== '') throw new NotSupportedError('CAST avec troncature de caractères non blancs (avertissement Db2 non simulé)');
  return target.varying ? v.slice(0, target.n) : v.slice(0, target.n).padEnd(target.n);
}

// DIGITS : valeur absolue sans signe ni point, zéros de tête jusqu'à la longueur du type
function digits(v: number, t: SqlType | undefined): string {
  const n = t && numberCharLength('DIGITS', t);
  if (!n || (t?.kind !== 'int' && t?.kind !== 'dec')) throw new NotSupportedError('Fonction SQL DIGITS d\'une chaîne, d\'un flottant ou d\'un argument de type inconnu');
  const text = t.kind === 'dec' ? Math.abs(v).toFixed(t.s).replace('.', '') : String(Math.abs(v));
  return text.padStart(n, '0');
}

// CHAR d'un nombre : entier justifié à gauche sur 6/11/20, décimal sur 2+p avec échelle conservée (zéros de fin) ; décimal de valeur absolue < 1 :
// la référence n'indique pas le zéro avant la virgule, refusé
function numberToChar(v: number, t: SqlType | undefined): string {
  const n = t && numberCharLength('CHAR', t);
  if (!n || (t?.kind !== 'int' && t?.kind !== 'dec')) throw new NotSupportedError('Fonction SQL CHAR d\'un flottant ou d\'un argument de type inconnu');
  if (t.kind === 'dec' && t.s > 0 && Math.abs(v) < 1) throw new NotSupportedError('Fonction SQL CHAR d\'un décimal de valeur absolue inférieure à 1');
  return (t.kind === 'dec' ? v.toFixed(t.s) : String(v)).padEnd(n);
}

export function conversionFunction(call: CallExpr, values: SqlValue[], arity: (min: number, max: number) => void): SqlValue {
  const name = call.name;
  const args = values.map(v => (v instanceof TimestampDuration ? String(v) : v));   // durée d'horodatage : son texte
  if ((name === 'CHAR' || name === 'VARCHAR') && isDateTime(args[0])) {
    arity(1, 2);
    return charOfDateTime(args[0], args[1]);
  }
  if (name === 'CHAR' || name === 'VARCHAR') {
    if (call.args.length > 1) throw new NotSupportedError(`Fonction SQL ${name} avec longueur ou caractère décimal`);
    arity(1, 1);
    const v = args[0];
    if (v === null || typeof v === 'string') return v;
    if (name === 'VARCHAR' || typeof v !== 'number') throw new NotSupportedError(`Fonction SQL ${name} d'un nombre`);
    return numberToChar(v, typeOf(call.args[0]));
  }
  arity(1, name === 'DEC' || name === 'DECIMAL' ? 3 : 1);
  const v = args[0];
  if (name === 'DIGITS') {
    if (v === null) return null;
    if (typeof v !== 'number') throw new NotSupportedError('Fonction SQL DIGITS d\'une chaîne ou d\'un booléen');
    return digits(v, typeOf(call.args[0]));
  }
  const target = conversionType(call, typeOf(call.args[0]));
  if (v === null) return null;
  if (!target) throw new NotSupportedError(`Fonction SQL ${name} : précision et échelle constantes de type connu exigées`);
  return target.kind === 'char' ? toChar(v, target) : toNumeric(v, target);
}
