// Découpage d'une expression SQL en jetons (utilisé par expression.ts).
import { NotSupportedError } from '../errors';

export type Token = { start?: number } & (
  | { kind: 'string'; value: string }
  | { kind: 'number'; value: number; text: string }
  | { kind: 'host'; name: string }
  | { kind: 'word'; value: string }
  | { kind: 'op'; value: string }
  | { kind: 'lparen' }
  | { kind: 'rparen' }
  | { kind: 'comma' });

export function tokenize(text: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < text.length) {
    const rest = text.slice(i);
    const ch = text[i];
    const before = tokens.length;
    const startAt = i;
    let m: RegExpMatchArray | null;
    if (/\s/.test(ch)) {
      i++;
    } else if (ch === "'") {
      let value = '';
      i++;
      while (true) {
        if (i >= text.length) throw new Error(`Chaîne non terminée dans l'expression SQL : ${text}`);
        if (text[i] === "'") {
          if (text[i + 1] === "'") { value += "'"; i += 2; continue; }
          i++;
          break;
        }
        value += text[i++];
      }
      tokens.push({ kind: 'string', value });
    } else if ((m = rest.match(/^\d+(?:\.\d*)?|^\.\d+/))) {
      tokens.push({ kind: 'number', value: Number(m[0]), text: m[0] });
      i += m[0].length;
    } else if ((m = rest.match(/^:([A-Za-z_$#@][\w$#@]*(?:\.[\w$#@]+)?)/))) {
      tokens.push({ kind: 'host', name: m[1] });
      i += m[0].length;
    } else if (rest.startsWith('--')) {
      throw new NotSupportedError(`Commentaire SQL dans l'expression : ${text}`);   // jamais lu comme deux signes moins
    } else if ((m = rest.match(/^(<=|>=|<>|!=|\|\||=|<|>|\+|-|\*|\/)/))) {
      tokens.push({ kind: 'op', value: m[0] });
      i += m[0].length;
    } else if (ch === '(') {
      tokens.push({ kind: 'lparen' });
      i++;
    } else if (ch === ')') {
      tokens.push({ kind: 'rparen' });
      i++;
    } else if (ch === ',') {
      tokens.push({ kind: 'comma' });
      i++;
    } else if ((m = rest.match(/^[A-Za-z_][\w$#@]*(?:\.(?:[A-Za-z_][\w$#@]*|\*))?/))) {   // corr.col et corr.* : lisibles surtout dans une sous-requête (texte conservé)
      tokens.push({ kind: 'word', value: m[0] });
      i += m[0].length;
    } else {
      throw new NotSupportedError(`Caractère '${ch}' dans l'expression SQL : ${text}`);
    }
    if (tokens.length > before) tokens[before].start = startAt;
  }
  return tokens;
}
