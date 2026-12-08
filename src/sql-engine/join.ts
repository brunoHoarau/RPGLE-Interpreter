// Noms de corrélation (alias de table) et qualification des colonnes : table.col, alias.col.
import { NotSupportedError } from '../errors';
import { SqlError } from './types';
import { mapOutsideSubqueries } from './text';

// Mots qui suivent une table dans un FROM et ne sont donc pas un alias
export const NOT_AN_ALIAS = /^(WHERE|GROUP|HAVING|ORDER|FETCH|FOR|WITH|OPTIMIZE|JOIN|INNER|LEFT|RIGHT|FULL|CROSS|NATURAL|EXCEPTION|UNION|EXCEPT|INTERSECT|ON|USING)$/i;

export interface FromTable { name: string; exposed: string; hasAlias: boolean; rest: string }

// "table [[AS] alias] reste" : le nom exposé est l'alias s'il y en a un (il masque alors le nom de la table)
export function parseFromTable(text: string): FromTable | undefined {
  const m = /^(\w+(?:\s*[./]\s*\w+)?)(?:\s+AS\s+(\w+)|\s+(\w+))?\s*(.*)$/is.exec(text);
  if (!m) return undefined;
  const alias = m[2] ?? (m[3] !== undefined && !NOT_AN_ALIAS.test(m[3]) ? m[3] : undefined);
  // Un mot de clause pris à tort pour un alias (m[3]) fait partie du reste
  const rest = m[2] === undefined && m[3] !== undefined && alias === undefined ? `${m[3]} ${m[4]}`.trim() : m[4];
  return { name: m[1], exposed: (alias ?? m[1].replace(/^.*[./]/, '')).toUpperCase(), hasAlias: alias !== undefined, rest };
}

// Retire le qualifieur "exposé." des colonnes (hors littéraux) ; un autre qualifieur (nom masqué par l'alias, inconnu) : -206
export function stripQualifier(text: string, from: FromTable): string {
  // Le texte des sous-requêtes est conservé : leurs références à la requête externe sont résolues plus tard (subquery.ts)
  return mapOutsideSubqueries(text, chunk => stripChunk(chunk, from));
}

function stripChunk(text: string, from: FromTable): string {
  let out = '';
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (ch === "'" || ch === '"') {
      const end = text.indexOf(ch, i + 1);
      const stop = end < 0 ? text.length : end + 1;
      out += text.slice(i, stop);
      i = stop;
      continue;
    }
    const m = /^([A-Za-z_][\w$#@]*)\.(?=[A-Za-z_*])/.exec(text.slice(i));
    if (m && !/[\w$#@:.]/.test(text[i - 1] ?? ' ')) {
      if (m[1].toUpperCase() !== from.exposed) throw new SqlError(`Qualifieur inconnu : ${m[1].toUpperCase()}`, -206, '42703');
      i += m[0].length;
      continue;
    }
    // Un nombre décimal (1.5) ou une variable hôte qualifiée (:ds.champ) n'est pas un qualifieur
    const skip = /^(?::[\w$#@]+(?:\.[\w$#@]+)?|\d+(?:\.\d*)?|[A-Za-z_][\w$#@]*)/.exec(text.slice(i));
    const len = skip ? skip[0].length : 1;
    out += text.slice(i, i + len);
    i += len;
  }
  return out;
}
