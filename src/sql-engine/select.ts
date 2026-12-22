// SELECT / SELECT INTO : analyse et filtrage (planSelect, partagé avec les curseurs), puis affectation INTO.
import type { TableDefinition } from '../context';
import { isDataStructure } from '../datatypes';
import { NotSupportedError } from '../errors';
import { parseAggregate } from './aggregate';
import { materializeDerived } from './derived';
import { evaluateExpression } from './evaluate';
import { parseExpression } from './expression';
import { groupRows, hasAggregate } from './group';
import { parseFromTable, stripQualifier } from './join';
import { JOIN_TABLE, planFrom } from './join-rows';
import { parseFetchFirst, parseOrderBy, sortRows } from './order';
import type { OrderKey } from './order';
import { isReservedSqlWord } from './reserved';
import { columnNames, getTable, resultFor, tableColumnNames } from './support';
import { findTopLevelWord, splitTopLevel } from './text';
import { assignRow, parseIntoTargets } from './into';
import type { IntoTarget } from './into';
import type { HostVariables, SQLResult } from './types';
import { SqlError } from './types';
import { compileWhere } from './where';
import { annotateLengths } from './length';
import { resolveSubqueries } from './subquery';
import { checkExpression } from './select-scope';
import { planSimpleSelect } from './select-run';
import { planJoinSelect } from './select-join';

// Résultat de l'analyse d'un SELECT : lignes retenues (filtrées, triées, limitées) et liste demandée
export interface SelectPlan { table: TableDefinition; items: string[]; targets: IntoTarget[]; hasInto: boolean; rows: any[] }

// Colonnes d'une liste de SELECT : celles de la liste, ou toutes celles de la table pour *
export function selectedColumns(plan: SelectPlan): string[] {
  return plan.items[0] !== '*' ? plan.items : tableColumnNames(plan.table, plan.rows[0]);
}

// Coupe la fin d'un SELECT : [WHERE ...] [ORDER BY ...] [FETCH FIRST n ROWS ONLY] [FOR READ ONLY | FOR FETCH ONLY]
function splitTail(tail: string): { where: string; groupBy?: string; having?: string; orderBy?: string; fetchFirst?: string } {
  let rest = tail;
  const cut = (word: string): string | undefined => {
    const at = findTopLevelWord(rest, word);
    if (at < 0) return undefined;
    const part = rest.slice(at).trim();
    rest = rest.slice(0, at).trim();
    return part;
  };
  // Fin d'un SELECT DB2 for i : [FOR READ ONLY] [OPTIMIZE FOR n ROWS] [WITH isolation] ; isolation et OPTIMIZE FOR sans effet ici
  const isolation = cut('WITH');
  if (isolation !== undefined && !/^WITH\s+(NC|UR|CS|RS|RR)$/i.test(isolation)) throw new NotSupportedError(`Clause '${isolation}'`);
  const optimize = cut('OPTIMIZE');
  if (optimize !== undefined && !/^OPTIMIZE\s+FOR\s+\d+\s+ROWS?$/i.test(optimize)) throw new NotSupportedError(`Clause '${optimize}'`);
  const forPart = cut('FOR');
  if (forPart !== undefined && !/^FOR\s+(READ|FETCH)\s+ONLY$/i.test(forPart)) {
    throw new NotSupportedError(/^FOR\s+UPDATE\b/i.test(forPart) ? 'FOR UPDATE (mise à jour positionnée)' : `Clause '${forPart}'`);
  }
  const fetchFirst = cut('FETCH');
  const orderPart = cut('ORDER');
  const orderBy = orderPart === undefined ? undefined : /^ORDER\s+BY\s+(.+)$/i.exec(orderPart)?.[1];
  if (orderPart !== undefined && orderBy === undefined) throw new NotSupportedError(`Clause '${orderPart}'`);
  const havingPart = cut('HAVING');
  const having = havingPart === undefined ? undefined : /^HAVING\s+(.+)$/i.exec(havingPart)?.[1];
  if (havingPart !== undefined && having === undefined) throw new NotSupportedError(`Clause '${havingPart}'`);
  const groupPart = cut('GROUP');
  const groupBy = groupPart === undefined ? undefined : /^GROUP\s+BY\s+(.+)$/i.exec(groupPart)?.[1];
  if (groupPart !== undefined && groupBy === undefined) throw new NotSupportedError(`Clause '${groupPart}'`);
  return { where: rest, ...(groupBy !== undefined ? { groupBy } : {}), ...(having !== undefined ? { having } : {}),
    ...(orderBy !== undefined ? { orderBy } : {}), ...(fetchFirst !== undefined ? { fetchFirst } : {}) };
}

// Ajoute à chaque ligne les colonnes calculées (clé : l'alias AS, sinon EXPRn où n est le rang dans la liste)
function addComputedColumns(rows: any[], items: string[], rawItems: string[], isExpression: boolean[], known: Set<string>, hostVars: HostVariables, tables: { [name: string]: TableDefinition }, exposed: string, table: TableDefinition): any[] {
  const computed = rawItems.flatMap((raw, i) => {
    if (!isExpression[i]) return [];
    const alias = /^(.*\S)\s+AS\s+([A-Za-z_][\w$#@]*)$/is.exec(raw);
    const expr = parseExpression(alias ? alias[1] : raw, known);
    checkExpression(expr, known, hostVars);
    annotateLengths(expr, table, hostVars);
    resolveSubqueries(expr, tables, hostVars, { exposed, columns: known });
    items[i] = alias ? alias[2].toUpperCase() : `EXPR${i + 1}`;
    return [{ key: items[i], expr }];
  });
  return rows.map(row => {
    const out = { ...row };
    for (const { key, expr } of computed) {
      const value = evaluateExpression(expr, row, hostVars);
      if (typeof value === 'boolean') throw new NotSupportedError(`Prédicat dans la liste d'un SELECT '${key}'`);
      out[key] = value;
    }
    return out;
  });
}

// Trie, après avoir calculé les clés cachées des termes ORDER BY qui sont des expressions (retirées ensuite des lignes)
export function sortWithExpressions(rows: any[], keys: OrderKey[], known: Set<string>, hostVars: HostVariables, table: TableDefinition): any[] {
  const computed = keys.filter(k => k.expr);
  if (computed.length === 0) return sortRows(rows, keys);
  for (const { expr } of computed) { checkExpression(expr!, known, hostVars); annotateLengths(expr!, table, hostVars); }
  const withKeys = rows.map(row => {
    const out = { ...row };
    for (const k of computed) out[k.column] = evaluateExpression(k.expr!, row, hostVars);
    return out;
  });
  return sortRows(withKeys, keys).map(row => {
    const out = { ...row };
    for (const k of computed) delete out[k.column];
    return out;
  });
}

// DISTINCT : une seule ligne par combinaison de valeurs sélectionnées (les NULL sont égaux entre eux), la première rencontrée
export function distinctRows(plan: SelectPlan): any[] {
  const seen = new Set<string>();
  const columns = selectedColumns(plan);
  return plan.rows.filter(row => {
    const key = JSON.stringify(columns.map(col => {
      const actual = Object.keys(row).find(k => k.toUpperCase() === col.toUpperCase());
      return actual === undefined ? null : row[actual];
    }));
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function planSelect(tables: { [name: string]: TableDefinition }, sql: string, hostVars: HostVariables, distinct = false): SelectPlan {
  // Table seule, ou jointure de tables (select-join.ts) : exécutée depuis l'arbre de l'instruction (select-run.ts) ; le reste passe par le chemin texte ci-dessous
  const simple = planSimpleSelect(tables, sql, hostVars, distinct) ?? planJoinSelect(tables, sql, hostVars, distinct);
  if (simple) return simple;
  // SELECT DISTINCT | ALL : le quantificateur est retiré, DISTINCT s'appliquera avant FETCH FIRST
  const quantifier = /^SELECT\s+(DISTINCT|ALL)\s+/i.exec(sql);
  if (quantifier) return planSelect(tables, `SELECT ${sql.slice(quantifier[0].length)}`, hostVars, quantifier[1].toUpperCase() === 'DISTINCT');
  // 1. Découpe : SELECT liste [INTO variables] FROM table [WHERE ...] [ORDER BY ...] [FETCH FIRST ...]
  const fromAt = findTopLevelWord(sql, 'FROM');
  if (fromAt < 0) throw new NotSupportedError('SELECT sans FROM');
  const intoAt = findTopLevelWord(sql, 'INTO');
  if (intoAt > fromAt) throw new NotSupportedError('INTO après FROM');
  const intoText = intoAt < 0 ? '' : sql.slice(intoAt + 4, fromAt).trim();
  // Table dérivée (FROM (SELECT ...) corr) : exécutée d'abord, remplacée par une table temporaire
  const derived = materializeDerived(tables, sql.slice(fromAt + 4).trim(), (all, inner) => {
    const plan = planSelect(all, inner, hostVars);
    return { columns: selectedColumns(plan), rows: plan.rows };
  });
  if (derived) return planSelect(derived.tables, `${sql.slice(0, fromAt + 4)} ${derived.from}`, hostVars, distinct);
  // Plusieurs tables : les lignes jointes forment une table virtuelle, sur laquelle le SELECT est analysé comme d'habitude
  const join = planFrom(tables, sql.slice(fromAt + 4).trim(), hostVars);
  if (join) {
    const rawList = sql.slice(6, intoAt < 0 ? fromAt : intoAt).trim();
    const aliases = new Set([...rawList.matchAll(/\bAS\s+([A-Za-z_][\w$#@]*)/gi)].map(m => m[1].toUpperCase()));
    // ORDER BY : un nom nu est d'abord cherché parmi les alias de la liste, puis parmi les colonnes des tables
    const orderAt = findTopLevelWord(join.rest, 'ORDER');
    const tail = orderAt < 0 ? join.rewrite(join.rest, false)
      : `${join.rewrite(join.rest.slice(0, orderAt), false)} ${join.rewrite(join.rest.slice(orderAt), false, aliases)}`;
    const rewritten = `SELECT ${join.rewrite(rawList, true)}${intoText === '' ? '' : ` INTO ${intoText}`} FROM ${JOIN_TABLE} ${tail}`;
    try {
      return planSelect({ ...tables, [JOIN_TABLE]: join.table }, rewritten, hostVars, distinct);
    } catch (error) {
      join.explain(error);
      throw error;
    }
  }
  const from = parseFromTable(sql.slice(fromAt + 4).trim());
  if (!from) throw new NotSupportedError(`Clause FROM '${sql.slice(fromAt + 4).trim()}'`);
  const after = [from.name, from.name, stripQualifier(from.rest, from)];
  const listText = stripQualifier(sql.slice(6, intoAt < 0 ? fromAt : intoAt).trim(), from);
  const parts = splitTail(after[2]);
  if (parts.where !== '' && !/^WHERE\s/i.test(parts.where)) throw new NotSupportedError(`Clause SELECT '${parts.where}'`);

  // La liste ne contient que *, des colonnes ou des agrégats COUNT/SUM/AVG/MIN/MAX(colonne) ; INTO que des variables hôtes sans indicateur
  // * mêlé à d'autres éléments : remplacé par les colonnes de la table, dans l'ordre
  const listed = splitTopLevel(listText, ',').map(c => c.trim());
  const rawItems = listed.length > 1 && listed.includes('*')
    ? listed.flatMap(c => c === '*' ? tableColumnNames(getTable(tables, after[1])) : [c])
    : listed;
  const aggregates = rawItems.map(c => parseAggregate(c));
  const items = rawItems.map((c, i) => aggregates[i]?.text ?? c.toUpperCase());
  // Ni * ni colonne ni agrégat : expression (fonctions, ||, calcul), évaluée ligne par ligne plus bas
  const isExpression = items.map((item, i) => item !== '*' && (!/^\w+$/.test(item) || /^\d+$/.test(item) || /^CURRENT_(DATE|TIME|TIMESTAMP)$/.test(item)) && !aggregates[i]);
  const targets = intoAt < 0 ? [] : parseIntoTargets(intoText);
  for (const target of targets) {
    // IBM remplit les sous-champs d'une DS entière : non simulé
    if (isDataStructure(hostVars.get(target.name))) throw new NotSupportedError(`INTO d'une structure de données entière ':${target.name}'`);
  }

  // 2. Table, filtrage WHERE, tri, limite
  const table = getTable(tables, after[1]);
  const knownColumns = columnNames(table);
  // CURRENT_DATE & co ne sont pas des colonnes : registre spécial, non supporté
  for (const [i, item] of items.entries()) {
    if (item !== '*' && !aggregates[i] && !isExpression[i] && isReservedSqlWord(item, knownColumns)) throw new NotSupportedError(`Liste de SELECT '${item}'`);
  }
  let rows = [...table.data];
  if (parts.where !== '') rows = rows.filter(compileWhere(parts.where.slice(5), table, hostVars, tables, from.exposed));
  const grouped = parts.groupBy !== undefined || parts.having !== undefined || aggregates.some(a => a !== undefined) || rawItems.some(hasAggregate);
  if (isExpression.includes(true)) {
    // Groupé : les expressions sont évaluées par groupRows ; seule leur clé de sortie (alias AS, sinon EXPRn) est fixée ici
    if (grouped) isExpression.forEach((isExpr, i) => { if (isExpr) items[i] = /\sAS\s+([A-Za-z_][\w$#@]*)$/i.exec(rawItems[i])?.[1].toUpperCase() ?? `EXPR${i + 1}`; });
    else rows = addComputedColumns(rows, items, rawItems, isExpression, knownColumns, hostVars, tables, from.exposed, table);
  }
  const plan: SelectPlan = { table, items, targets, hasInto: intoAt >= 0, rows };
  if (grouped) {
    // Groupes (GROUP BY, HAVING, agrégats) : une ligne par groupe ; sans GROUP BY, un seul groupe, toujours présent
    plan.rows = groupRows({ table, rows, items, rawItems, expressionItems: isExpression, aggregates, groupBy: parts.groupBy, having: parts.having, orderBy: parts.orderBy, known: knownColumns, hostVars, tables });
  } else if (parts.orderBy !== undefined) {
    // Les colonnes calculées de la liste (alias) sont des clés de tri valables
    const known = new Set([...knownColumns, ...items.filter((_, i) => isExpression[i])]);
    plan.rows = sortWithExpressions(rows, parseOrderBy(parts.orderBy, selectedColumns(plan), known), known, hostVars, table);
  }
  if (distinct) plan.rows = distinctRows(plan);
  if (parts.fetchFirst !== undefined) plan.rows = plan.rows.slice(0, parseFetchFirst(parts.fetchFirst));
  return plan;
}

// === SELECT ===
export function executeSelect(tables: { [name: string]: TableDefinition }, sql: string, hostVars: HostVariables): SQLResult {
  const { items, targets, hasInto, rows } = planSelect(tables, sql, hostVars);
  if (hasInto && items[0] !== '*' && targets.length !== items.length) {
    throw new SqlError(`SELECT INTO : ${items.length} colonne(s) pour ${targets.length} variable(s) hôte(s)`, -313, '07001');
  }
  // 3. Gestion INTO : autant de variables que de colonnes (SQLCOD -313), une seule ligne (SQLCOD -811)
  if (hasInto && rows.length > 0) {
    const firstRow = rows[0];
    const selected = items[0] === '*' ? Object.keys(firstRow).map(k => k.toUpperCase()) : items;
    if (targets.length !== selected.length) {
      throw new SqlError(`SELECT INTO : ${selected.length} colonne(s) pour ${targets.length} variable(s) hôte(s)`, -313, '07001');
    }
    if (rows.length > 1) throw new SqlError('SELECT INTO : plusieurs lignes trouvées', -811, '21000');

    // Toutes les colonnes sont validées, puis les NULL repérés (SQLCOD -305 sans indicateur), avant d'affecter quoi que ce soit
    const values = selected.map(targetCol => {
      const actualCol = Object.keys(firstRow).find(k => k.toUpperCase() === targetCol);
      if (actualCol === undefined) throw new Error(`Colonne inconnue: ${targetCol}`);
      return firstRow[actualCol];
    });
    assignRow(targets, selected, values, hostVars);
  }

  return resultFor(rows, rows.length);
}
