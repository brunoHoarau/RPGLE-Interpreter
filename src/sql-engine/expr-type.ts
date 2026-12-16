// Types SQL des expressions arithmétiques (réf. Db2 for i SQL : opérateurs arithmétiques, constantes entières).
// L'évaluateur ne voit que des valeurs JS : le type d'un opérande est posé sur les feuilles (colonne, variable hôte) avant l'évaluation
// (annotateLengths) ou déduit du texte du littéral. Un type absent est « inconnu » : aucune règle de type n'est alors appliquée.
import type { DataTypeNode } from '../types';
import type { SqlExpr } from './expression';

// Entier binaire : 16 bits (SMALLINT), 32 bits (INTEGER), 64 bits (BIGINT)
export type SqlType = { kind: 'int'; bits: 16 | 32 | 64 };

export const INT32_MIN = -2147483648;
export const INT32_MAX = 2147483647;

// Type SQL d'une colonne ou d'une variable hôte déclarée (SMALLINT = int(5), INTEGER = int(10), BIGINT = int(20))
export function declaredType(type: DataTypeNode | undefined): SqlType | undefined {
  if (type?.typeName !== 'int') return undefined;
  return type.length === 5 ? { kind: 'int', bits: 16 } : type.length === 10 ? { kind: 'int', bits: 32 } : type.length === 20 ? { kind: 'int', bits: 64 } : undefined;
}

// Constante entière : INTEGER si elle tient dans un entier large, sinon BIGINT ; une constante décimale (avec point) reste de type inconnu
export function literalType(expr: Extract<SqlExpr, { kind: 'literal' }>): SqlType | undefined {
  if (typeof expr.value !== 'number' || expr.numText === undefined || !/^\d+$/.test(expr.numText)) return undefined;
  if (expr.value <= INT32_MAX) return { kind: 'int', bits: 32 };
  return expr.numText.length <= 15 ? { kind: 'int', bits: 64 } : undefined;
}

export function typeOf(expr: SqlExpr): SqlType | undefined {
  switch (expr.kind) {
    case 'literal': return literalType(expr);
    case 'column': case 'host': return expr.sqlType;
    // SMALLINT devient INTEGER sous un signe moins
    case 'unary': { const t = typeOf(expr.operand); return t && expr.op === '-' && t.bits === 16 ? { kind: 'int', bits: 32 } : t; }
    case 'binary': return expr.op === '+' || expr.op === '-' || expr.op === '*' || expr.op === '/' ? integerResult(typeOf(expr.left), typeOf(expr.right)) : undefined;
    default: return undefined;
  }
}

// Deux entiers : calcul binaire, résultat INTEGER (BIGINT si un opérande l'est) ; sinon inconnu
export function integerResult(a: SqlType | undefined, b: SqlType | undefined): SqlType | undefined {
  return a && b ? { kind: 'int', bits: a.bits === 64 || b.bits === 64 ? 64 : 32 } : undefined;
}
