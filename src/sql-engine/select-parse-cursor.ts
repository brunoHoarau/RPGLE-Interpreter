// Curseur sur les jetons d'une instruction SELECT, partagé par select-parse.ts et select-parse-from.ts.
import { NotSupportedError } from '../errors';
import type { Token } from './expression-tokens';
import { SqlError } from './types';

// columns : noms de colonnes connus (majuscules), pour qu'une colonne nommée DATE ou USER ne soit pas lue comme registre spécial
// fromStart : rang du premier jeton après FROM ; unsupported : refus de l'exécution pour la forme du FROM (jointure entre parenthèses ou imbriquée à droite), avec son libellé
export interface Cursor { tokens: Token[]; text: string; pos: number; columns?: Set<string> | null; fromStart?: number; unsupported?: string }

// Mots qui ouvrent une clause ou une jointure : jamais un nom de colonne ni un alias
export const CLAUSE_WORDS = /^(SELECT|FROM|WHERE|GROUP|HAVING|ORDER|FETCH|FOR|WITH|OPTIMIZE|INTO|JOIN|INNER|LEFT|RIGHT|FULL|CROSS|NATURAL|EXCEPTION|UNION|EXCEPT|INTERSECT|ON|USING)$/i;

export const wordAt = (c: Cursor, offset = 0): string | undefined => {
  const t = c.tokens[c.pos + offset];
  return t?.kind === 'word' ? t.value.toUpperCase() : undefined;
};
export const isWord = (c: Cursor, word: string, offset = 0): boolean => wordAt(c, offset) === word;
export const isKind = (c: Cursor, kind: Token['kind'], offset = 0): boolean => c.tokens[c.pos + offset]?.kind === kind;

export const describeNext = (c: Cursor): string => {
  const t = c.tokens[c.pos];
  return !t ? 'fin de la requête' : t.kind === 'lparen' ? "'('" : t.kind === 'rparen' ? "')'" : t.kind === 'comma' ? "','"
    : t.kind === 'host' ? `':${t.name}'` : t.kind === 'string' ? `'${t.value}'` : `'${t.kind === 'number' ? t.text : t.value}'`;
};

// Erreur de syntaxe SQL (SQLCOD -104)
export const syntaxError = (c: Cursor, expected: string): never => {
  throw new SqlError(`Erreur de syntaxe SQL près de ${describeNext(c)} (attendu : ${expected}) : ${c.text}`, -104, '42601');
};

export const expectKind = (c: Cursor, kind: 'lparen' | 'rparen' | 'comma'): void => {
  if (!isKind(c, kind)) syntaxError(c, kind === 'lparen' ? "'('" : kind === 'rparen' ? "')'" : "','");
  c.pos++;
};

// Texte restant à partir du jeton courant (pour les libellés de refus)
export const restText = (c: Cursor, from = c.pos): string => c.text.slice(c.tokens[from]?.start ?? c.text.length).trim();

export const refuse = (what: string): never => { throw new NotSupportedError(what); };

// Nom simple (sans point) : alias, colonne de USING
export const takeName = (c: Cursor, what: string): string => {
  const t = c.tokens[c.pos];
  if (t?.kind !== 'word' || t.value.includes('.') || CLAUSE_WORDS.test(t.value)) return syntaxError(c, what);
  c.pos++;
  return t.value.toUpperCase();
};
