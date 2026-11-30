// DDS : découpage de la zone 45-80 (après continuations) en littéral initial et mots-clés NOM / NOM(args)
import { ddsError } from './columns';

export interface ScannedKeyword {
  name: string;
  args?: string;
  offset: number; // position du mot-clé dans le texte assemblé
}

export interface ScannedArea {
  literal?: string;
  keywords: ScannedKeyword[];
}

const isBlank = (c: string): boolean => c === ' ' || c === '\t';

// Fin d'un littéral ouvert en `start` (index de l'apostrophe) : renvoie l'index après l'apostrophe fermante
function literalEnd(text: string, start: number, fail: (m: string) => Error): number {
  let i = start + 1;
  while (i < text.length) {
    if (text[i] === "'") {
      if (text[i + 1] === "'") i += 2;
      else return i + 1;
    } else i++;
  }
  throw fail('littéral non fermé (apostrophe de fin manquante)');
}

// lineAt : numéro de ligne source d'une position du texte assemblé
export function scanArea(text: string, lineAt: (offset: number) => number, path: string, allowLiteral: boolean): ScannedArea {
  const fail = (offset: number) => (m: string) => ddsError(path, lineAt(offset), m);
  const result: ScannedArea = { keywords: [] };
  let seenLiteral = false;
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    if (isBlank(c)) {
      i++;
    } else if (c === "'") {
      if (!allowLiteral || seenLiteral || result.keywords.length > 0) {
        throw fail(i)("apostrophe orpheline : un littéral n'est permis qu'en début de zone d'une constante");
      }
      const end = literalEnd(text, i, fail(i));
      result.literal = text.slice(i + 1, end - 1).replace(/''/g, "'");
      seenLiteral = true;
      i = end;
    } else if (c === ')') {
      throw fail(i)('parenthèse fermante sans ouvrante');
    } else {
      const start = i;
      while (i < text.length && !isBlank(text[i]) && text[i] !== '(') {
        if (text[i] === "'") throw fail(i)(`apostrophe orpheline dans le mot-clé "${text.slice(start, i + 1)}"`);
        if (text[i] === ')') throw fail(i)('parenthèse fermante sans ouvrante');
        i++;
      }
      const keyword: ScannedKeyword = { name: text.slice(start, i).toUpperCase(), offset: start };
      if (text[i] === '(') {
        let depth = 1;
        const argStart = ++i;
        while (i < text.length && depth > 0) {
          if (text[i] === "'") i = literalEnd(text, i, fail(i));
          else {
            if (text[i] === '(') depth++;
            else if (text[i] === ')') depth--;
            i++;
          }
        }
        if (depth > 0) throw fail(start)(`parenthèse non fermée dans le mot-clé ${keyword.name}`);
        keyword.args = text.slice(argStart, i - 1);
      }
      result.keywords.push(keyword);
    }
  }
  return result;
}
