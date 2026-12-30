// Exécution d'un fullselect (select-parse-setop.ts) : chaque opérande SELECT est exécuté par le chemin habituel (planTreeSelect, avec la portée externe
// de la sous-requête s'il y en a une), puis les lignes sont combinées colonne par colonne. Les noms de colonnes sont ceux de l'opérande de gauche (R1).
import type { TableDefinition } from '../context';
import { isDateTime } from '../datetime';
import { compareValues } from './order';
import type { OuterBinding } from './select-outer';
import type { Query, SetOrderItem } from './select-ast';
import type { IntoTarget } from './into';
import { parserOf } from './select-query';
import { planTreeSelect } from './select-tree';
import { selectedColumns } from './select';
import type { SelectPlan } from './select';
import type { HostVariables } from './types';
import { SqlError } from './types';

type Tables = { [name: string]: TableDefinition };
interface Result { columns: string[]; rows: any[][]; targets: IntoTarget[]; hasInto: boolean }

export function planQuery(tables: Tables, query: Query, hostVars: HostVariables, distinct: boolean, outer?: OuterBinding): SelectPlan {
  const { columns, rows, targets, hasInto } = evaluate(tables, query, hostVars, outer);
  const keep = distinct ? distinctOf(rows) : rows;
  return {
    table: { columns: columns.map(name => ({ name, type: 'AUTO' })), data: [] } as TableDefinition,
    items: columns, targets, hasInto,
    rows: keep.map(row => Object.fromEntries(columns.map((name, i) => [name, row[i]]))),
  };
}

function evaluate(tables: Tables, q: Query, hostVars: HostVariables, outer?: OuterBinding): Result {
  if (q.kind === 'select') {
    const plan = planTreeSelect(tables, parserOf(q.sql), hostVars, false, outer);
    const columns = selectedColumns(plan);
    const rows = plan.rows.map(row => columns.map(name => {
      const key = name in row ? name : Object.keys(row).find(k => k.toUpperCase() === name.toUpperCase());
      return key === undefined ? null : row[key];
    }));
    return { columns, rows, targets: plan.targets, hasInto: plan.hasInto };
  }
  const left = evaluate(tables, q.left, hostVars, outer);
  const right = evaluate(tables, q.right, hostVars, outer);
  if (left.columns.length !== right.columns.length) {
    throw new SqlError(`${q.op} : ${left.columns.length} colonne(s) à gauche, ${right.columns.length} à droite`, -421, '42826');
  }
  left.columns.forEach((_, i) => {
    const [a, b] = [classOf(left.rows, i), classOf(right.rows, i)];
    if (a && b && (a === 'num') !== (b === 'num')) throw new SqlError(`${q.op} : types incompatibles pour la colonne ${i + 1}`, -415, '42825');
  });
  const keys = new Set(right.rows.map(keyOf));
  const rows = q.op === 'UNION' ? (q.all ? [...left.rows, ...right.rows] : distinctOf([...left.rows, ...right.rows]))
    : distinctOf(left.rows).filter(row => keys.has(keyOf(row)) === (q.op === 'INTERSECT'));
  return { ...left, rows: finish(rows, left.columns, q) };
}

// Classe d'une colonne d'après ses valeurs (nombre, caractère, date/heure) ; undefined si elle n'a que des NULL (rien à contrôler)
function classOf(rows: any[][], i: number): 'num' | 'char' | 'date' | undefined {
  for (const row of rows) {
    const v = row[i];
    if (v === null || v === undefined) continue;
    return isDateTime(v) ? 'date' : typeof v === 'number' || typeof v === 'bigint' ? 'num' : 'char';
  }
  return undefined;
}

// Doublons : deux NULL sont égaux ; texte comparé sans les blancs de fin ; première ligne de chaque groupe conservée
const keyOf = (row: any[]): string => JSON.stringify(row.map(v => v === undefined ? null : typeof v === 'string' ? v.trimEnd() : v));
function distinctOf(rows: any[][]): any[][] {
  const seen = new Set<string>();
  return rows.filter(row => { const key = keyOf(row); return seen.has(key) ? false : (seen.add(key), true); });
}

// ORDER BY (nom du résultat ou numéro) puis FETCH FIRST de l'opération
function finish(rows: any[][], columns: string[], q: Extract<Query, { kind: 'setop' }>): any[][] {
  let out = rows;
  if (q.orderBy) {
    const terms = q.orderBy.map(item => ({ index: indexOf(item, columns), descending: item.descending }));
    const isNull = (v: any) => v === null || v === undefined;
    out = rows.map((row, i) => ({ row, i })).sort((x, y) => {
      for (const { index, descending } of terms) {
        const [a, b] = [x.row[index], y.row[index]];
        const order = isNull(a) || isNull(b) ? (isNull(a) ? (isNull(b) ? 0 : 1) : -1) : compareValues(a, b);
        if (order !== 0) return descending ? -order : order;
      }
      return x.i - y.i;
    }).map(entry => entry.row);
  }
  return q.fetchFirst === undefined ? out : out.slice(0, q.fetchFirst);
}

function indexOf(item: SetOrderItem, columns: string[]): number {
  if (item.ordinal !== undefined) {
    if (item.ordinal < 1 || item.ordinal > columns.length) throw new SqlError(`ORDER BY ${item.ordinal} : numéro de colonne hors du résultat`, -125, '42805');
    return item.ordinal - 1;
  }
  const at = columns.findIndex(name => name.toUpperCase() === item.name);
  // Hypothèse : SQL0208 (SQLSTATE 42707), colonne d'ORDER BY absente du résultat (non vérifiable dans la référence locale)
  if (at < 0) throw new SqlError(`ORDER BY ${item.name} : colonne absente du résultat`, -208, '42707');
  return at;
}
