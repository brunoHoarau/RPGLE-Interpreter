// Fonctions numériques scalaires Db2 for i : MOD, SIGN, CEILING, FLOOR, ROUND, TRUNCATE, POWER, SQRT (réf. Db2 for i SQL).
// Une chaîne en argument est convertie en flottant double précision par Db2 : refusée ici. MOD, ROUND et TRUNCATE dépendent du type
// de l'argument (exactitude décimale ou flottante) : type inconnu ou flottant (ROUND, TRUNCATE) refusé.
import { NotSupportedError } from '../errors';
import { decimalMod, roundTo } from './decimal';
import { typeOf } from './expr-type';
import type { CallExpr } from './expression';
import type { SqlValue } from './evaluate';
import { SqlError } from './types';

type Helpers = { numeric: (v: SqlValue) => number | null; arity: (min: number, max: number) => void };

export function numericFunction(call: CallExpr, args: SqlValue[], h: Helpers): SqlValue {
  const name = call.name;
  const values = args.map(h.numeric);
  if (values.some(v => v === null)) return null;
  const [a, b] = values as number[];
  switch (name) {
    case 'SIGN': h.arity(1, 1); return a > 0 ? 1 : a < 0 ? -1 : 0;
    case 'CEIL': case 'CEILING': h.arity(1, 1); return Math.ceil(a) || 0;
    case 'FLOOR': h.arity(1, 1); return Math.floor(a) || 0;
    case 'SQRT':
      h.arity(1, 1);
      if (a < 0) throw new NotSupportedError('Fonction SQL SQRT d\'un nombre négatif (erreur Db2 non documentée dans la référence)');
      return Math.sqrt(a);
    case 'POWER': case 'POW': {
      h.arity(2, 2);
      if ((a === 0 && b < 0) || (a < 0 && !Number.isInteger(b))) throw new NotSupportedError(`Fonction SQL ${name} hors de son domaine (erreur Db2 non documentée dans la référence)`);
      const r = Math.pow(a, b);
      if (!Number.isFinite(r)) throw new NotSupportedError(`Fonction SQL ${name} : résultat hors de la plage des flottants`);
      return r;
    }
    case 'MOD': {
      h.arity(2, 2);
      const [ta, tb] = call.args.map(typeOf);
      if (!ta || !tb) throw new NotSupportedError('Fonction SQL MOD d\'un opérande de type inconnu');
      if (b === 0) throw new SqlError('MOD : division par zéro', -801, '22012');
      return ta.kind === 'double' || tb.kind === 'double' ? a % b : decimalMod(a, b);
    }
    default: {
      // ROUND, TRUNCATE (TRUNC) : le second argument est le nombre de décimales (0 s'il est omis)
      h.arity(1, 2);
      const t = typeOf(call.args[0]);
      if (t?.kind !== 'int' && t?.kind !== 'dec') throw new NotSupportedError(`Fonction SQL ${name} d'un argument flottant ou de type inconnu`);
      const places = b ?? 0;
      if (!Number.isInteger(places)) throw new NotSupportedError(`Fonction SQL ${name} avec un nombre de décimales non entier`);
      return roundTo(a, places, name === 'ROUND' ? 'round' : 'trunc');
    }
  }
}
