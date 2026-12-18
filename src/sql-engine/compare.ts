// Comparaisons SQL et motifs LIKE, sur des valeurs non NULL.
import { isDateTime } from '../datetime';
import { compareDateTimes } from './datetime-value';
import { SqlError } from './types';

// Motif LIKE : % = suite quelconque, _ = un caractère ; ESCAPE rend le caractère suivant littéral
const escapeRegex = (c: string) => c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function likeMatches(value: string, pattern: string, escape?: string): boolean {
  if (escape !== undefined && escape.length !== 1) throw new SqlError('ESCAPE doit contenir un seul caractère', -130, '22019');
  let source = '^';
  for (let i = 0; i < pattern.length; i++) {
    const ch = pattern[i];
    if (escape !== undefined && ch === escape) {
      const next = pattern[++i];
      if (next === undefined || !'%_'.concat(escape).includes(next)) throw new SqlError('Motif LIKE : séquence ESCAPE invalide', -130, '22025');
      source += escapeRegex(next);
    } else if (ch === '%') source += '[\\s\\S]*';
    else if (ch === '_') source += '[\\s\\S]';
    else source += escapeRegex(ch);
  }
  return new RegExp(source + '$').test(value);
}

// Une comparaison avec NULL n'est jamais vraie. Un nombre comparé à une chaîne
// numérique est comparé numériquement ; les chaînes ignorent les blancs de fin.
export function compare(left: any, op: string, right: any): boolean {
  if (left === null || left === undefined || right === null || right === undefined) return false;

  if (isDateTime(left) || isDateTime(right)) return orderTest(op, compareDateTimes(left, right), 0);
  let a: any = left;
  let b: any = right;
  const asNumber = (v: any) => (typeof v === 'number' ? v : String(v).trim() === '' ? NaN : Number(v));
  if (typeof left === 'number' || typeof right === 'number') {
    const na = asNumber(left);
    const nb = asNumber(right);
    if (!isNaN(na) && !isNaN(nb)) {
      a = na;
      b = nb;
    }
  }
  if (typeof a !== 'number' || typeof b !== 'number') {
    a = String(a).trimEnd();
    b = String(b).trimEnd();
  }

  return orderTest(op, a, b);
}

function orderTest(op: string, a: any, b: any): boolean {
  switch (op) {
    case '=': return a === b;
    case '<>': case '!=': return a !== b;
    case '<': return a < b;
    case '>': return a > b;
    case '<=': return a <= b;
    case '>=': return a >= b;
    default: throw new Error(`Opérateur SQL non supporté: ${op}`);
  }
}
