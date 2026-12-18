// Jointures : lignes composites. Chaque colonne d'une ligne composite a pour clé "S<rang de la table dans le FROM>__<COLONNE>" :
// deux tables (ou deux occurrences d'une même table) ont chacune leurs colonnes, même de même nom. Les références du texte SQL
// sont résolues vers ces clés avant l'analyse du SELECT, qui s'exécute ensuite sur la table virtuelle des lignes composites.
import type { TableDefinition } from '../context';
import { mapOutsideSubqueries } from './text';
import { NotSupportedError } from '../errors';
import { parseFromTable } from './join';
import type { FromTable } from './join';
import { getTable, tableColumnNames } from './support';
import type { HostVariables } from './types';
import { SqlError } from './types';
import { compileWhere } from './where';

export const JOIN_TABLE = '__JOIN__';

interface JoinSource { exposed: string; columns: string[]; types: Map<string, string | undefined> }   // types : type déclaré (tables.json) de chaque colonne
export interface JoinPlan { table: TableDefinition; rest: string; rewrite(text: string, inList: boolean, aliases?: Set<string>): string; explain(error: unknown): void }

const internalName = (rank: number, column: string): string => `S${rank}__${column}`;
const JOIN_START = /^(,|(INNER|CROSS|LEFT|RIGHT|FULL|NATURAL|EXCEPTION|JOIN)\b)/i;
// Fin d'une condition ON : prochaine jointure, virgule ou clause du SELECT (hors parenthèses et littéraux ; LEFT( est une fonction)
const ON_END = /^(WHERE|GROUP|HAVING|ORDER|FETCH|FOR|WITH|OPTIMIZE|UNION|JOIN|INNER|CROSS|NATURAL|(LEFT|RIGHT|FULL)\s+(OUTER\s+)?JOIN|EXCEPTION\s+JOIN)\b/i;

function endOfCondition(text: string): number {
  let depth = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === "'" || ch === '"') {
      const end = text.indexOf(ch, i + 1);
      i = end < 0 ? text.length : end;
    } else if (ch === '(') depth++;
    else if (ch === ')') depth--;
    else if (depth === 0 && ch === ',') return i;
    else if (depth === 0 && /[A-Za-z]/.test(ch) && !/[\w$#@]/.test(text[i - 1] ?? ' ') && ON_END.test(text.slice(i))) return i;
  }
  return text.length;
}

// Un * ou corr.* n'est un élément de la liste du SELECT que s'il est entier et de premier niveau (ni COUNT(*), ni expression)
function isWholeItem(before: string, after: string, inList: boolean): boolean {
  const flat = before.replace(/'(?:[^']|'')*'/g, '');
  const depth = (flat.match(/\(/g)?.length ?? 0) - (flat.match(/\)/g)?.length ?? 0);
  return inList && depth === 0 && /(^|,)\s*$/.test(before) && /^\s*(,|$)/.test(after);
}

// Remplace les références de colonnes (qualifiées ou nues) par les clés des lignes composites ; "corr.*" devient la liste des colonnes
// aliases : noms (AS) de la liste du SELECT, prioritaires sur les colonnes quand le nom est nu (ORDER BY)
// using : colonnes de USING (nom -> rangs des tables fusionnées) ; un nom nu désigne alors COALESCE de ces colonnes, un nom qualifié est refusé
// star : développement de * (USING : colonnes communes d'abord, puis les autres colonnes de chaque table) ; undefined sans USING
function rewriteRefs(text: string, sources: JoinSource[], using: Map<string, number[]>, inList: boolean, aliases = new Set<string>(), star?: () => string): string {
  let out = '';
  let prev = '';
  for (let i = 0; i < text.length;) {
    const rest = text.slice(i);
    const literal = /^'(?:[^']|'')*'|^"[^"]*"|^:[\w$#@]+(?:\.[\w$#@]+)?|^\d+(?:\.\d*)?/.exec(rest);
    const word = /^[A-Za-z_][\w$#@]*/.exec(rest);
    if (literal) {
      out += literal[0];
      i += literal[0].length;
      prev = '';
    } else if (word) {
      const after = rest.slice(word[0].length);
      const qualified = /^\s*\.\s*([A-Za-z_][\w$#@]*|\*)/.exec(after);
      const name = word[0].toUpperCase();
      let replacement = word[0];
      let length = word[0].length;
      if (qualified) {
        const rank = sources.findIndex(s => s.exposed === name);
        if (rank < 0) throw new SqlError(`Qualifieur inconnu : ${name}`, -206, '42703');
        length += qualified[0].length;
        if (qualified[1] === '*') {
          // corr.* n'est valable qu'en élément entier, de premier niveau, de la liste : ni alias, ni dans une expression, ni ailleurs
          if (!isWholeItem(out, rest.slice(length), inList)) throw new SqlError(`${name}.* n'est pas valable ici`, -104, '42601');
          if (sources[rank].columns.some(c => using.get(c)?.includes(rank))) throw new NotSupportedError(`${name}.* avec une colonne de USING`);
          replacement = sources[rank].columns.map(c => internalName(rank, c)).join(', ');
        } else {
          const column = qualified[1].toUpperCase();
          if (using.get(column)?.includes(rank)) throw new NotSupportedError(`Référence qualifiée ${name}.${column} à une colonne de USING`);
          if (!sources[rank].columns.includes(column)) throw new SqlError(`Colonne inconnue: ${name}.${column}`, -206, '42703');
          replacement = internalName(rank, column);
        }
      } else if (using.has(name) && !/^as$/i.test(prev) && !/^\s*\(/.test(after) && !aliases.has(name)) {
        replacement = `COALESCE(${using.get(name)!.map(rank => internalName(rank, name)).join(', ')})`;
      } else if (!/^as$/i.test(prev) && !/^\s*\(/.test(after) && !aliases.has(name)) {
        // Colonne nue : une seule table doit la posséder (vérification statique) ; sinon mot-clé ou nom d'alias, laissé tel quel
        const owners = sources.flatMap((s, rank) => s.columns.includes(name) ? [rank] : []);
        if (owners.length > 1) throw new SqlError(`Colonne ambiguë: ${name}`, -203, '42702');
        if (owners.length === 1) replacement = internalName(owners[0], name);
      }
      out += replacement;
      i += length;
      prev = word[0];
    } else if (text[i] === '*' && star && isWholeItem(out, rest.slice(1), inList)) {
      out += star();
      i++;
      prev = '';
    } else {
      out += text[i];
      if (!/\s/.test(text[i])) prev = '';
      i++;
    }
  }
  return out;
}

// Analyse un FROM à plusieurs tables ; undefined pour une table seule. La condition ON est évaluée pendant la jointure.
export function planFrom(tables: { [name: string]: TableDefinition }, fromText: string, hostVars: HostVariables): JoinPlan | undefined {
  const first = parseFromTable(fromText);
  if (!first || !JOIN_START.test(first.rest)) return undefined;
  const sources: JoinSource[] = [];
  const add = (ref: FromTable): any[] => {
    const table = getTable(tables, ref.name);
    if (sources.some(s => s.exposed === ref.exposed)) throw new SqlError(`Nom de corrélation en double : ${ref.exposed}`, -212, '42712');
    const columns = tableColumnNames(table);
    const types = new Map(table.columns.map(c => [c.name.toUpperCase(), c.type]));
    const rank = sources.push({ exposed: ref.exposed, columns, types }) - 1;
    return table.data.map(row => {
      const keys = new Map(Object.keys(row).map(k => [k.toUpperCase(), k]));
      return Object.fromEntries(columns.map(c => [internalName(rank, c), row[keys.get(c) ?? c] ?? null]));
    });
  };
  const virtual = (data: any[]): TableDefinition => ({
    columns: sources.flatMap((s, rank) => s.columns.map(c => ({ name: internalName(rank, c), type: s.types.get(c) }) as any)), data,
  });
  const using = new Map<string, number[]>();
  let usingJoins = 0;
  let rows = add(first);
  let rest = first.rest;
  for (;;) {
    const join = /^(,)\s*|^(?:(INNER|(?:LEFT|RIGHT|FULL)(?:\s+OUTER)?)\s+)?(JOIN)\b\s*|^(CROSS)\s+JOIN\b\s*/i.exec(rest);
    if (!join) {
      const other = /^(?:LEFT|RIGHT|NATURAL|EXCEPTION)\b(?:\s+\w+)?/i.exec(rest);
      if (other) throw new NotSupportedError(`${other[0].toUpperCase()} JOIN`);
      return { table: virtual(rows), rest, rewrite: (text, inList, aliases) => {
        const star = using.size === 0 ? undefined : () => {
          if (usingJoins > 1) throw new NotSupportedError('SELECT * avec plusieurs jointures USING');
          const common = [...using].map(([c, ranks]) => `COALESCE(${ranks.map(r => internalName(r, c)).join(', ')}) AS ${c}`);
          const others = sources.flatMap((src, rank) => src.columns.filter(c => !using.get(c)?.includes(rank)).map(c => internalName(rank, c)));
          return [...common, ...others].join(', ');
        };
        return mapOutsideSubqueries(text, chunk => rewriteRefs(chunk, sources, using, inList, aliases, star));
      }, explain: error => explainNames(error, sources) };
    }
    const kind = join[3] === undefined ? 'CROSS' : (join[2]?.split(/\s/)[0].toUpperCase() ?? 'INNER');
    const ref = parseFromTable(rest.slice(join[0].length));
    if (!ref) throw new NotSupportedError(`Clause FROM '${rest}'`);
    const leftNull = nullRow(sources, 0);   // colonnes des tables déjà jointes, à NULL (RIGHT JOIN)
    const right = add(ref);
    const rightNull = nullRow(sources, sources.length - 1);   // colonnes de la nouvelle table, à NULL (LEFT JOIN)
    let predicate: ((row: any) => boolean) | undefined;
    rest = ref.rest;
    if (kind !== 'CROSS') {
      const on = /^ON\b\s*/i.exec(rest);
      const named = /^USING\s*\(([^)]*)\)\s*/i.exec(rest);
      if (!on && !named) throw new NotSupportedError('JOIN sans condition ON ni USING');
      let condition: string;
      if (named) {
        usingJoins++;
        condition = usingCondition(named[1], sources, using);
        rest = rest.slice(named[0].length).trim();
      } else {
        const end = endOfCondition(rest.slice(on![0].length));
        condition = rewriteRefs(rest.slice(on![0].length, on![0].length + end), sources, using, false);
        rest = rest.slice(on![0].length + end).trim();
      }
      predicate = compileWhere(condition, virtual([]), hostVars);
    }
    const matches = (left: any, r: any): any | undefined => {
      const row = { ...left, ...r };
      return !predicate || predicate(row) ? row : undefined;
    };
    // ON décide des paires ; une ligne sans paire est conservée, complétée de NULL, par LEFT (gauche) ou RIGHT (droite)
    if (kind === 'FULL') {
      const paired = new Set<number>();
      const joined = rows.flatMap(left => {
        const pairs = right.flatMap((r, i) => {
          const row = matches(left, r);
          if (row) paired.add(i);
          return row ?? [];
        });
        return pairs.length > 0 ? pairs : [{ ...left, ...rightNull }];
      });
      rows = [...joined, ...right.flatMap((r, i) => paired.has(i) ? [] : [{ ...leftNull, ...r }])];
    } else if (kind === 'RIGHT') {
      rows = right.flatMap(r => {
        const pairs = rows.flatMap(left => matches(left, r) ?? []);
        return pairs.length > 0 ? pairs : [{ ...leftNull, ...r }];
      });
    } else {
      rows = rows.flatMap(left => {
        const pairs = right.flatMap(r => matches(left, r) ?? []);
        return pairs.length > 0 || kind !== 'LEFT' ? pairs : [{ ...left, ...rightNull }];
      });
    }
  }
}

// USING (c1, c2) : égalité colonne à colonne entre la table de gauche (ou la fusion déjà faite) et la nouvelle table, de rang le dernier
function usingCondition(list: string, sources: JoinSource[], using: Map<string, number[]>): string {
  const rank = sources.length - 1;
  return list.split(',').map(item => {
    const column = item.trim().toUpperCase();
    if (!/^[A-Z_][\w$#@]*$/.test(column)) throw new SqlError(`USING : nom de colonne invalide '${item.trim()}'`, -104, '42601');
    const owners = sources.slice(0, rank).flatMap((s, i) => s.columns.includes(column) ? [i] : []);
    const left = using.get(column) ?? owners;
    if (left.length === 0 || !sources[rank].columns.includes(column)) throw new SqlError(`Colonne inconnue: ${column}`, -206, '42703');
    if (left.length > 1 && !using.has(column)) throw new SqlError(`Colonne ambiguë: ${column}`, -203, '42702');
    using.set(column, [...left, rank]);
    const leftText = left.length > 1 ? `COALESCE(${left.map(i => internalName(i, column)).join(', ')})` : internalName(left[0], column);
    return `${leftText} = ${internalName(rank, column)}`;
  }).join(' AND ');
}

// Ligne dont toutes les colonnes des tables de rang >= from sont NULL (côté non apparié d'une jointure externe)
function nullRow(sources: JoinSource[], from: number): any {
  return Object.fromEntries(sources.flatMap((s, rank) => rank < from ? [] : s.columns.map(c => [internalName(rank, c), null])));
}

// Un message d'erreur né de la table virtuelle cite le nom écrit (alias.COLONNE) et non la clé interne S<rang>__COLONNE
function explainNames(error: unknown, sources: JoinSource[]): void {
  if (!(error instanceof Error)) return;
  error.message = error.message.replace(/\bS(\d+)__([A-Za-z0-9_$#@]+)/g, (all, rank: string, column: string) => {
    const source = sources[Number(rank)];
    return source ? `${source.exposed}.${column}` : all;
  });
}
