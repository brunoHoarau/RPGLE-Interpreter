// Fonctions scalaires de chaîne Db2 for i complémentaires (réf. Db2 for i SQL : LPAD, RPAD, ASCII, CHR, CHAR_LENGTH, INSTR,
// LOCATE_IN_STRING, POSITION, OVERLAY, TRANSLATE, SOUNDEX, DIFFERENCE). Les cas à comportement non documenté sont refusés.
import { NotSupportedError } from '../errors';
import type { SqlValue } from './evaluate';
import { padFixed, stringFunction } from './string-functions';
import type { Helpers } from './string-functions';

const refuse = (what: string): never => { throw new NotSupportedError(what); };

// Entier demandé : non entier refusé (conversion implicite en INTEGER non simulée)
const integer = (n: number, what: string): number => Number.isInteger(n) ? n : refuse(`${what} avec une valeur non entière`);

const SOUNDEX_CODES: Record<string, string> = { B: '1', F: '1', P: '1', V: '1', C: '2', G: '2', J: '2', K: '2', Q: '2', S: '2', X: '2', Z: '2', D: '3', T: '3', L: '4', M: '5', N: '5', R: '6' };

function soundex(value: string): string {
  const s = value.replace(/ +$/, '').toUpperCase();
  if (!/^[A-Z]+$/.test(s)) return refuse('Fonction SQL SOUNDEX d\'une chaîne vide ou contenant autre chose que des lettres (traitement non documenté)');
  if (/[HW]/.test(s.slice(1))) return refuse('Fonction SQL SOUNDEX d\'une chaîne contenant H ou W après la première lettre (traitement non documenté)');
  let code = s[0];
  let previous = SOUNDEX_CODES[s[0]] ?? '';
  for (const c of s.slice(1)) {
    const digit = SOUNDEX_CODES[c] ?? '';
    if (digit && digit !== previous) code += digit;
    previous = digit;
  }
  return code.padEnd(4, '0').slice(0, 4);
}

function pad(name: string, args: SqlValue[], h: Helpers): SqlValue {
  h.arity(2, 3);
  const s = h.text(args[0], name);
  const n = h.numeric(args[1]);
  const fill = args.length > 2 ? h.text(args[2], name) : ' ';
  if (s === null || n === null || fill === null) return null;
  if (integer(n, `Fonction SQL ${name}`) < 0 || n > 32740) return refuse(`Fonction SQL ${name} avec une longueur négative ou supérieure à 32740 (erreur Db2 non documentée)`);
  const full = padFixed(s, h.types[0]);
  if (full.length >= n) return full.slice(0, n);
  if (fill === '') return full;
  const filler = fill.repeat(Math.ceil((n - full.length) / fill.length)).slice(0, n - full.length);
  return name === 'LPAD' ? filler + full : full + filler;
}

function locateInString(args: SqlValue[], h: Helpers): SqlValue {
  h.arity(2, 4);
  const s = h.text(args[0], 'INSTR');
  const f = h.text(args[1], 'INSTR');
  const start = args.length > 2 ? h.numeric(args[2]) : 1;
  const instance = args.length > 3 ? h.numeric(args[3]) : 1;
  if (s === null || f === null || start === null || instance === null) return null;
  integer(start, 'Fonction SQL INSTR');
  integer(instance, 'Fonction SQL INSTR');
  if (start === 0) return refuse('Fonction SQL INSTR avec un départ nul (erreur Db2 non documentée)');
  if (instance < 1) return refuse('Fonction SQL INSTR avec une instance inférieure à 1 (erreur Db2 non documentée)');
  if (f === '') return 1;
  if (s === '') return 0;
  const first = start > 0 ? start : s.length + start + 1;
  if (first < 1 || first > s.length) return refuse('Fonction SQL INSTR avec un départ hors de la chaîne (comportement non documenté)');
  const last = s.length - f.length + 1;
  let found = 0;
  if (start > 0) {
    for (let p = first; p <= last; p++) if (s.startsWith(f, p - 1) && ++found === instance) return p;
  } else {
    for (let p = Math.min(first, last); p >= 1; p--) if (s.startsWith(f, p - 1) && ++found === instance) return p;
  }
  return 0;
}

function overlay(args: SqlValue[], h: Helpers): SqlValue {
  h.arity(3, 4);
  const s = h.text(args[0], 'OVERLAY');
  const ins = h.text(args[1], 'OVERLAY');
  const start = h.numeric(args[2]);
  const length = args.length > 3 ? h.numeric(args[3]) : undefined;
  if (s === null || ins === null || start === null || length === null) return null;
  if (length === undefined) return refuse('Fonction SQL OVERLAY sans longueur (valeur par défaut non documentée)');
  const source = padFixed(s, h.types[0]);
  integer(start, 'Fonction SQL OVERLAY');
  integer(length, 'Fonction SQL OVERLAY');
  if (source.length === 0 || start < 1 || start > source.length + 1 || length < 0 || length > source.length) {
    return refuse('Fonction SQL OVERLAY avec une source vide, un départ hors de 1..longueur+1 ou une longueur hors de 0..longueur (erreur Db2 non documentée)');
  }
  return source.slice(0, start - 1) + padFixed(ins, h.types[1]) + source.slice(start - 1 + length);
}

function translate(args: SqlValue[], h: Helpers): SqlValue {
  h.arity(1, 4);
  if (args.length === 2) return refuse('Fonction SQL TRANSLATE avec seulement la table de sortie (table d\'entrée par défaut en EBCDIC non simulée)');
  const [s, to, from, fill] = args.map(a => h.text(a, 'TRANSLATE'));
  if (s === null) return null;
  if (args.length === 1) return [...s].map(c => { const u = c.toUpperCase(); return u.length === 1 ? u : c; }).join('');
  if (to === null || from === null || fill === null) return null;
  const padding = fill ?? ' ';
  if (padding.length !== 1) return refuse('Fonction SQL TRANSLATE avec un caractère de remplissage de longueur différente de 1 (erreur Db2 non documentée)');
  if (to!.length > 256 || from!.length > 256) return refuse('Fonction SQL TRANSLATE avec une table de plus de 256 caractères (erreur Db2 non documentée)');
  const target = to!.padEnd(from!.length, padding);
  return [...padFixed(s, h.types[0])].map(c => { const i = from!.indexOf(c); return i < 0 ? c : target[i]; }).join('');
}

export function extraStringFunction(name: string, args: SqlValue[], h: Helpers): SqlValue {
  switch (name) {
    case 'LPAD': case 'RPAD': return pad(name, args, h);
    case 'ASCII': {
      h.arity(1, 1);
      const s = h.text(args[0], name);
      if (s === null) return null;
      const code = s.charCodeAt(0);
      return s === '' || code > 127 ? refuse('Fonction SQL ASCII d\'une chaîne vide ou d\'un caractère hors ASCII de base (conversion EBCDIC non simulée)') : code;
    }
    case 'CHR': {
      h.arity(1, 1);
      const n = h.numeric(args[0]);
      if (n === null) return null;
      if (integer(n, name) < 0 || n > 255) return null;
      if (n === 0) return ' ';
      return n >= 32 && n <= 126 ? String.fromCharCode(n) : refuse('Fonction SQL CHR d\'un code hors de 32..126 (conversion EBCDIC non simulée)');
    }
    case 'CHAR_LENGTH': case 'CHARACTER_LENGTH': {
      h.arity(1, 1);
      const s = h.text(args[0], name);
      return s === null ? null : padFixed(s, h.types[0]).length;
    }
    case 'INSTR': case 'LOCATE_IN_STRING': return locateInString(args, h);
    case 'POSITION': return stringFunction('LOCATE', (h.arity(2, 2), args), h);   // POSITION(recherche IN source)
    case 'OVERLAY': return overlay(args, h);
    case 'TRANSLATE': return translate(args, h);
    case 'SOUNDEX': {
      h.arity(1, 1);
      const s = h.text(args[0], name);
      return s === null ? null : soundex(s);
    }
    default: {
      h.arity(2, 2);   // DIFFERENCE : nombre de positions identiques des deux codes SOUNDEX
      const a = h.text(args[0], name);
      const b = h.text(args[1], name);
      if (a === null || b === null) return null;
      const [x, y] = [soundex(a), soundex(b)];
      return [...x].filter((c, i) => c === y[i]).length;
    }
  }
}
