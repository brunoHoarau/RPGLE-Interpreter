// Fonctions scalaires de chaîne Db2 for i (réf. Db2 for i SQL : LEFT, RIGHT, CONCAT, REPLACE, POSSTR, LOCATE, SUBSTRING).
// Seuls les cas dont le résultat ne dépend pas de l'attribut de longueur de l'opérande sont exécutés : les autres sont refusés.
import { NotSupportedError } from '../errors';
import type { SqlValue } from './evaluate';

type Helpers = {
  text: (v: SqlValue, what: string) => string | null;
  numeric: (v: SqlValue) => number | null;
  arity: (min: number, max: number) => void;
};

export function stringFunction(name: string, args: SqlValue[], h: Helpers): SqlValue {
  switch (name) {
    case 'LEFT': case 'RIGHT': {
      h.arity(2, 2);
      const s = h.text(args[0], name);
      const n = h.numeric(args[1]);
      if (s === null || n === null) return null;
      // Longueur du résultat = n : au-delà de la chaîne, blancs de bourrage ou erreur selon l'attribut de longueur, non connu ici
      if (!Number.isInteger(n) || n < 0 || n > s.length) {
        throw new NotSupportedError(`Fonction SQL ${name} avec une longueur négative ou supérieure à celle de la chaîne (remplissage ou erreur selon l'attribut de longueur)`);
      }
      return name === 'LEFT' ? s.slice(0, n) : s.slice(s.length - n);
    }
    case 'CONCAT': {
      h.arity(2, 2);
      const a = h.text(args[0], name);
      const b = h.text(args[1], name);
      return a === null || b === null ? null : a + b;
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
