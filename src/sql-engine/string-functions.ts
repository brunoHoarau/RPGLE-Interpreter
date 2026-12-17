// Fonctions scalaires de chaîne Db2 for i (réf. Db2 for i SQL : LEFT, RIGHT, CONCAT, REPLACE, POSSTR, LOCATE, SUBSTRING).
// Seuls les cas dont le résultat ne dépend pas de l'attribut de longueur de l'opérande sont exécutés : les autres sont refusés.
import { NotSupportedError } from '../errors';
import type { SqlValue } from './evaluate';
import type { SqlType } from './expr-type';

export type Helpers = {
  text: (v: SqlValue, what: string) => string | null;
  numeric: (v: SqlValue) => number | null;
  arity: (min: number, max: number) => void;
  types: (SqlType | undefined)[];                 // types statiques des arguments (expr-type.ts)
  isLiteral: (index: number) => boolean;
};

// Un CHAR(n) fixe garde ses blancs de bourrage même si la valeur stockée n'en porte pas
export const padFixed = (s: string, t: SqlType | undefined): string => (t?.kind === 'char' && !t.varying ? s.padEnd(t.n) : s);

const refuse = (what: string): never => { throw new NotSupportedError(what); };

export function stringFunction(name: string, args: SqlValue[], h: Helpers): SqlValue {
  switch (name) {
    case 'LEFT': case 'RIGHT': {
      h.arity(2, 2);
      const s = h.text(args[0], name);
      const n = h.numeric(args[1]);
      if (s === null || n === null) return null;
      // Longueur du résultat = n, entre 0 et l'attribut de longueur de l'argument (erreur Db2 au-delà, code non documenté : refusé).
      // Attribut inconnu : seule une longueur dans la chaîne est exécutée
      const t = h.types[0];
      const attr = t?.kind === 'char' ? t.n : s.length;
      if (!Number.isInteger(n) || n < 0 || n > attr) {
        return refuse(`Fonction SQL ${name} avec une longueur négative ou supérieure à l'attribut de longueur de la chaîne (erreur Db2 non documentée dans la référence)`);
      }
      const full = padFixed(s, t);
      if (name === 'LEFT') return full.padEnd(n).slice(0, n);
      // RIGHT : un VARCHAR plus court que n serait complété, côté non documenté
      return n > full.length ? refuse('Fonction SQL RIGHT d\'un VARCHAR plus court que la longueur demandée (position du bourrage non documentée)') : full.slice(full.length - n);
    }
    case 'CONCAT': {
      h.arity(2, 2);
      const a = h.text(args[0], name);
      const b = h.text(args[1], name);
      return a === null || b === null ? null : padFixed(a, h.types[0]) + padFixed(b, h.types[1]);
    }
    case 'REPEAT': {
      h.arity(2, 2);
      if (typeof args[0] === 'number' || typeof args[0] === 'boolean') return refuse('Fonction SQL REPEAT d\'un nombre (conversion en chaîne non simulée)');
      const s = h.text(args[0], name);
      const n = h.numeric(args[1]);
      if (s === null || n === null) return null;
      if (!Number.isInteger(n) || n < 0) return refuse('Fonction SQL REPEAT avec une répétition négative ou non entière (erreur Db2 non documentée)');
      const full = padFixed(s, h.types[0]);
      // Attribut de longueur du résultat : 32740 au plus si le nombre est constant, 4000 sinon
      if (full.length * n > (h.isLiteral(1) ? 32740 : 4000)) return refuse('Fonction SQL REPEAT dont le résultat dépasse l\'attribut de longueur (erreur Db2 non documentée)');
      return full.repeat(n);
    }
    case 'SPACE': {
      h.arity(1, 1);
      if (typeof args[0] === 'string') return refuse('Fonction SQL SPACE d\'une chaîne (conversion en entier non simulée)');
      const n = h.numeric(args[0]);
      if (n === null) return null;
      if (!Number.isInteger(n) || n < 0 || n > (h.isLiteral(0) ? 32740 : 4000) || (n === 0 && h.isLiteral(0))) {
        return refuse('Fonction SQL SPACE avec un nombre de blancs hors de 1..32740 (constante) ou 0..4000 (erreur Db2 non documentée)');
      }
      return ' '.repeat(n);
    }
    case 'REPLACE': {
      h.arity(3, 3);
      const [s, from, to] = args.map(a => h.text(a, name));
      if (s === null || from === null || to === null) return null;
      if (from === '') throw new NotSupportedError('Fonction SQL REPLACE avec une chaîne cherchée vide (comportement non documenté)');
      return s.split(from).join(to);
    }
    case 'POSSTR': case 'LOCATE': {
      h.arity(2, name === 'POSSTR' ? 2 : 3);
      // POSSTR(source, recherche) ; LOCATE(recherche, source [, départ])
      const [source, search] = name === 'POSSTR' ? [args[0], args[1]] : [args[1], args[0]];
      const s = h.text(source, name);
      const f = h.text(search, name);
      const start = args.length > 2 ? h.numeric(args[2]) : 1;
      if (s === null || f === null || start === null) return null;
      if (!Number.isInteger(start) || start < 1 || start > s.length + 1) {
        throw new NotSupportedError('Fonction SQL LOCATE avec un départ nul, négatif ou après la fin de la chaîne');
      }
      if (f === '') return 1;
      if (s === '') return 0;
      const i = s.indexOf(f, start - 1);
      return i < 0 ? 0 : i + 1;
    }
    default: {
      // SUBSTRING : contrairement à SUBSTR, le départ peut être hors de la chaîne ; pas de remplissage
      h.arity(2, 3);
      const s = h.text(args[0], name);
      const start = h.numeric(args[1]);
      const len = args.length > 2 ? h.numeric(args[2]) : undefined;
      if (s === null || start === null || len === null) return null;
      if (len !== undefined && len < 0) throw new NotSupportedError('Fonction SQL SUBSTRING avec une longueur négative');
      const end = len === undefined ? s.length : start + len - 1;
      const from = Math.max(start, 1);
      return end < from ? '' : s.slice(from - 1, end);
    }
  }
}
