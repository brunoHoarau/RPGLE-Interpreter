// DDS : lecture des paramètres de mots-clés (mots séparés par des blancs, littéraux entre apostrophes, groupes entre parenthèses)
import type { DdsCondition } from './parse';

export interface Word { text: string; quoted: boolean }

// Mots d'un texte de paramètres : un littéral 'a b' (apostrophe doublée '') est un seul mot
export function words(text: string): Word[] {
  const result: Word[] = [];
  let i = 0;
  while (i < text.length) {
    if (/\s/.test(text[i])) { i++; continue; }
    if (text[i] === "'") {
      let value = '';
      i++;
      while (i < text.length && !(text[i] === "'" && text[i + 1] !== "'")) {
        if (text[i] === "'") i++;
        value += text[i++];
      }
      i++;
      result.push({ text: value, quoted: true });
    } else {
      const start = i;
      while (i < text.length && !/\s/.test(text[i])) i++;
      result.push({ text: text.slice(start, i), quoted: false });
    }
  }
  return result;
}

// Groupes entre parenthèses de premier niveau "(a b) (c d)" et mots hors parenthèses
export function groupsOf(args: string): { groups: Word[][]; bare: Word[] } {
  const groups: Word[][] = [];
  let rest = '';
  let i = 0;
  while (i < args.length) {
    if (args[i] === "'") {
      const start = i++;
      while (i < args.length && !(args[i] === "'" && args[i + 1] !== "'")) i += args[i] === "'" ? 2 : 1;
      i++;
      rest += args.slice(start, i);
    } else if (args[i] === '(') {
      let depth = 1;
      const start = ++i;
      while (i < args.length && depth > 0) {
        if (args[i] === "'") {
          i++;
          while (i < args.length && !(args[i] === "'" && args[i + 1] !== "'")) i += args[i] === "'" ? 2 : 1;
        } else if (args[i] === '(') depth++;
        else if (args[i] === ')') depth--;
        i++;
      }
      groups.push(words(args.slice(start, i - 1)));
    } else rest += args[i++];
  }
  return { groups, bare: words(rest) };
}

// Condition de displays.json : "N40 41" ; undefined si aucun indicateur
export function conditionText(conditions: DdsCondition[]): string | undefined {
  if (conditions.length === 0) return undefined;
  return conditions.map(c => (c.negated ? 'N' : '') + String(c.indicator).padStart(2, '0')).join(' ');
}

// Dernier segment d'un nom qualifié : *LIBL/CLIREF -> CLIREF (sans casse, sans bibliothèque)
export const baseName = (text: string): string => text.slice(text.lastIndexOf('/') + 1).toUpperCase();

export type ResolveField = (file: string | undefined, field: string) => string | undefined;

// Contexte de conversion : chemin du source, résolveur de types, fichier de référence (REF), format courant
export interface Ctx { path: string; resolve: ResolveField; refFile?: string; format?: string }

export const refuse = (ctx: Ctx, message: string): Error => new Error(`${ctx.path} : ${message}`);
export const place = (ctx: Ctx, line: number): string => `${ctx.format === undefined ? 'niveau fichier' : `format ${ctx.format}`}, ligne ${line}`;
