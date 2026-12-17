// Fonctions mathématiques scalaires Db2 for i : LN, EXP, LOG10, ANTILOG, PI, SIN, COS, TAN, COT, ASIN, ACOS, ATAN, ATAN2, SINH, COSH,
// TANH, ATANH, DEGREES, RADIANS, RANDOM/RAND, GREATEST/LEAST (réf. Db2 for i SQL). Résultat double précision ; une chaîne en argument
// (conversion en flottant) est refusée. Hors du domaine de définition, la référence ne cite pas de SQLCODE : refus explicite.
import { NotSupportedError } from '../errors';
import { compare } from './compare';
import type { SqlValue } from './evaluate';

type Helpers = { numeric: (v: SqlValue) => number | null; arity: (min: number, max: number) => void };


const outOfDomain = (name: string): never => {
  throw new NotSupportedError(`Fonction SQL ${name} hors de son domaine de définition (erreur Db2 non documentée dans la référence)`);
};

// Les fonctions à un argument numérique : calcul, et domaine d'entrée éventuel
const UNARY: Record<string, { fn: (x: number) => number; domain?: (x: number) => boolean }> = {
  LN: { fn: Math.log, domain: x => x > 0 },
  LOG10: { fn: Math.log10, domain: x => x > 0 },
  EXP: { fn: Math.exp },
  ANTILOG: { fn: x => Math.pow(10, x) },
  SIN: { fn: Math.sin },
  COS: { fn: Math.cos },
  TAN: { fn: Math.tan },
  COT: { fn: x => 1 / Math.tan(x), domain: x => x !== 0 },
  ASIN: { fn: Math.asin, domain: x => x >= -1 && x <= 1 },
  ACOS: { fn: Math.acos, domain: x => x >= -1 && x <= 1 },
  ATAN: { fn: Math.atan },
  SINH: { fn: Math.sinh },
  COSH: { fn: Math.cosh },
  TANH: { fn: Math.tanh },
  ATANH: { fn: Math.atanh, domain: x => x > -1 && x < 1 },
  DEGREES: { fn: x => x * 180 / Math.PI },
  RADIANS: { fn: x => x * Math.PI / 180 },
};

const finite = (name: string, r: number): number => {
  if (!Number.isFinite(r)) throw new NotSupportedError(`Fonction SQL ${name} : résultat hors de la plage des flottants`);
  return r;
};

export function mathFunction(name: string, args: SqlValue[], h: Helpers): SqlValue {
  if (name === 'PI') { h.arity(0, 0); return Math.PI; }
  if (name === 'RAND' || name === 'RANDOM') {
    h.arity(0, 1);
    if (args.length > 0) throw new NotSupportedError(`Fonction SQL ${name} avec une graine (suite de nombres propre à Db2 non reproductible)`);
    return Math.random();
  }
  if (name === 'GREATEST' || name === 'LEAST') {
    h.arity(2, Infinity);
    if (args.some(a => a === null)) return null;
    if (new Set(args.map(a => typeof a)).size > 1) throw new NotSupportedError(`Fonction SQL ${name} d'arguments de types incompatibles`);
    const op = name === 'GREATEST' ? '>' : '<';
    return args.reduce((best, a) => compare(a, op, best) ? a : best);
  }
  if (name === 'ATAN2') {
    h.arity(2, 2);
    const [x, y] = args.map(h.numeric);
    return x === null || y === null ? null : Math.atan2(y, x);
  }
  h.arity(1, 1);
  const x = h.numeric(args[0]);
  if (x === null) return null;
  const { fn, domain } = UNARY[name];
  if (domain && !domain(x)) outOfDomain(name);
  return finite(name, fn(x));
}
