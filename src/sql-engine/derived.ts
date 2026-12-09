// Table dérivée : « FROM (SELECT ...) corr [(col, ...)] ». La sous-requête est exécutée à l'analyse du SELECT (donc à OPEN pour un curseur),
// son résultat devient une table temporaire __DTn, et le FROM est réécrit avec ce nom : jointures, alias et colonnes qualifiées fonctionnent ensuite comme pour
// une table ordinaire. Db2 for i exige le nom de corrélation. Une sous-requête de WHERE / ON (précédée de IN, EXISTS...) n'est pas une table dérivée.
import type { TableDefinition } from '../context';
import { NotSupportedError } from '../errors';
import { NOT_AN_ALIAS } from './join';
import { findClosingParen, findTopLevelWord } from './text';
import { SqlError } from './types';

type Tables = { [name: string]: TableDefinition };
export type RunSelect = (tables: Tables, sql: string) => { columns: string[]; rows: any[] };

// FROM réécrit et tables ajoutées ; undefined s'il n'y a aucune table dérivée
export function materializeDerived(tables: Tables, from: string, run: RunSelect): { tables: Tables; from: string } | undefined {
  const ends = ['WHERE', 'GROUP', 'HAVING', 'ORDER', 'FETCH', 'FOR', 'WITH'].map(w => findTopLevelWord(from, w)).filter(p => p >= 0);
  const limit = ends.length === 0 ? from.length : Math.min(...ends);
  const added: Tables = {};
  let out = '';
  let i = 0;
  while (i < limit) {
    const previous = /(?:^|,|\bJOIN)\s*$/i.test(from.slice(0, i));
    if (from[i] !== '(' || !previous || !/^\(\s*SELECT\b/i.test(from.slice(i))) { out += from[i++]; continue; }
    const close = findClosingParen(from, i + 1);
    if (close < 0) throw new SqlError('Parenthèse fermante manquante', -104, '42601');
    const correlation = /^\s*(?:AS\s+)?(\w+)\s*(?:\(([^)]*)\))?/i.exec(from.slice(close + 1));
    if (!correlation || NOT_AN_ALIAS.test(correlation[1])) throw new NotSupportedError('Table dérivée sans nom de corrélation (obligatoire dans Db2 for i)');
    const result = run({ ...tables, ...added }, from.slice(i + 1, close).trim());
    const names = correlation[2] === undefined ? result.columns : correlation[2].split(',').map(n => n.trim().toUpperCase());
    if (names.length !== result.columns.length) throw new SqlError('Nombre de noms de colonnes différent de celui de la table dérivée', -158, '42811');
    const table = `__DT${Object.keys(added).length}`;
    added[table] = {
      columns: names.map(name => ({ name, type: 'AUTO' })),
      data: result.rows.map(row => Object.fromEntries(names.map((name, k) => {
        const key = Object.keys(row).find(c => c.toUpperCase() === result.columns[k].toUpperCase());
        return [name, key === undefined ? null : row[key]];
      }))),
    } as TableDefinition;
    out += `${table} ${correlation[1]} `;
    i = close + 1 + correlation[0].length;
  }
  return Object.keys(added).length === 0 ? undefined : { tables: { ...tables, ...added }, from: out + from.slice(limit) };
}
