// SELECT groupé (GROUP BY, HAVING, agrégats) exécuté depuis l'arbre de select-parse.ts : mêmes règles que group.ts (qui reçoit du texte),
// mais les agrégats et les expressions sont déjà analysés. Chaque agrégat devient (sur l'arbre) une colonne cachée AGGn, chaque expression
// du GROUP BY une colonne cachée GRPn ; aucun texte SQL n'est réécrit. Toute erreur est levée telle quelle : l'appelant (select-run.ts)
// laisse alors le chemin texte, qui a le texte écrit, formuler le refus avec ses messages.
import type { TableDefinition } from '../context';
import { NotSupportedError } from '../errors';
import { SqlError } from './types';
import type { HostVariables } from './types';
import { childrenOf } from './expression';
import type { SqlExpr } from './expression';
import type { Aggregate } from './aggregate';
import { checkGroupExpression, checkHavingColumns, groupExpressionOf, hasSubquery, notGrouped, substituteGroupExprs } from './group-expression';
import type { GroupExpr } from './group-expression';
import { runGroups } from './group';
import type { OrderKey } from './order';
import type { SelectItem, SelectStmt } from './select-ast';
import { dmlResolver } from './modify-where';
import { exposedName, unqualifiedText } from './select-scope';
import { compileWhereExpr } from './where';

const aggregateText = (fn: string, distinct: boolean, arg: string): string => `${fn}(${distinct ? 'DISTINCT ' : ''}${arg})`;
const AGGREGATES = new Set(['COUNT', 'SUM', 'AVG', 'MIN', 'MAX']);

// Agrégat : COUNT SUM AVG MIN MAX ; MIN et MAX à plusieurs arguments sont des fonctions scalaires
export const isAggregate = (e: SqlExpr): boolean => e.kind === 'call' && AGGREGATES.has(e.name) && !((e.name === 'MIN' || e.name === 'MAX') && e.args.length > 1);
export const hasAggregate = (e: SqlExpr): boolean => isAggregate(e) || childrenOf(e).some(hasAggregate);
// MIN / MAX scalaire (plusieurs arguments) : le texte écrit de ses arguments s'il y en a un (fonction non supportée)
export const scalarMinMax = (e: SqlExpr): string | undefined =>
  e.kind === 'call' && (e.name === 'MIN' || e.name === 'MAX') && e.args.length > 1 ? e.argText ?? e.name : childrenOf(e).map(scalarMinMax).find(Boolean);

// Spécification de l'agrégat d'un appel : COUNT(*), FN([DISTINCT] colonne) ou FN([DISTINCT] expression) ; `text` est sa clé (l'expression y est numérotée #n)
function aggregateOf(call: Extract<SqlExpr, { kind: 'call' }>, argKeys: Map<string, string>, shown: (text: string) => string): Aggregate {
  const fn = call.name as Aggregate['fn'];
  const distinct = call.distinct === true;
  if (call.star) {
    if (fn !== 'COUNT' || distinct) throw new SqlError(`${fn}(*) : argument non valide`, -104, '42601');
    return { fn, arg: '*', text: 'COUNT(*)' };
  }
  if (call.args.length !== 1) throw new SqlError(`${fn} : argument non valide`, -104, '42601');
  const arg = call.args[0];
  if (arg.kind === 'column') return { fn, arg: arg.name, text: aggregateText(fn, distinct, arg.name), distinct };
  const written = shown(call.argText ?? '');
  if (hasAggregate(arg)) throw new SqlError(`${fn}(${written}) : un agrégat ne peut pas contenir un autre agrégat`, -120, '42903');
  if (hasSubquery(arg)) throw new NotSupportedError(`Sous-requête dans l'argument de ${fn}`);
  const json = JSON.stringify(arg);   // avant l'annotation des types : deux écritures égales donnent le même agrégat
  if (!argKeys.has(json)) argKeys.set(json, `#${argKeys.size + 1}`);   // clé sans minuscules (les noms de colonnes de sortie sont comparés en majuscules)
  const key = argKeys.get(json)!;
  const label = /'/.test(written) ? written.replace(/\s+/g, ' ') : written.replace(/\s+/g, ' ').toUpperCase();
  return { fn, arg: key, text: aggregateText(fn, distinct, key), distinct, expr: arg, label };
}

export interface GroupedQuery { stmt: SelectStmt; list: SelectItem[]; table: TableDefinition; rows: any[]; known: Set<string>; hostVars: HostVariables; tables: { [name: string]: TableDefinition } }

// Une ligne par groupe ; renvoie les clés de sortie de la liste et les lignes
export function runGroupedSelect(q: GroupedQuery): { items: string[]; rows: any[] } {
  const { stmt, known, hostVars } = q;
  const typing = { table: q.table, hostVars };
  const groupColumns: string[] = [];
  const groupExprs: GroupExpr[] = [];
  const exposed = stmt.from.kind === 'table' ? exposedName(stmt.from.name, stmt.from.alias) : undefined;
  const shown = (text: string | undefined): string => exposed ? unqualifiedText(text ?? '', exposed) : text ?? '';   // texte écrit, sans le qualifieur de la table (une seule source)
  for (const [at, term] of (stmt.groupBy ?? []).entries()) {
    if (term.kind === 'column') {
      if (known.size > 0 && !known.has(term.name)) throw new SqlError(`Colonne inconnue: ${term.name}`, -206, '42703');
      groupColumns.push(term.name);
    } else {
      const text = shown(stmt.texts.groupBy?.[at]);
      if (hasAggregate(term)) throw new SqlError(`GROUP BY '${text}' : un agrégat n'est pas permis dans GROUP BY`, -120, '42903');
      const g = groupExpressionOf(term, text, `GRP${groupExprs.length}`, known, typing);
      groupExprs.push(g);
      groupColumns.push(g.key);
    }
  }
  const specs = new Map<string, Aggregate>();
  const placeholders = new Map<string, string>();
  const argKeys = new Map<string, string>();
  // Remplace sur place chaque agrégat par sa colonne AGGn
  const rewrite = (e: SqlExpr): void => {
    if (isAggregate(e)) {
      const a = aggregateOf(e as Extract<SqlExpr, { kind: 'call' }>, argKeys, shown);
      specs.set(a.text, a);
      if (!placeholders.has(a.text)) placeholders.set(a.text, `AGG${placeholders.size}`);
      for (const k of Object.keys(e)) delete (e as any)[k];
      Object.assign(e, { kind: 'column', name: placeholders.get(a.text) });
      return;
    }
    childrenOf(e).forEach(rewrite);
  };
  const computed: { key: string; expr: SqlExpr }[] = [];
  const hiddenKeys: string[] = [];
  const compile = (e: SqlExpr, key: string, text: string): void => {
    rewrite(e);
    computed.push({ key, expr: checkGroupExpression(e, shown(text), known, groupColumns, groupExprs, typing) });
  };

  // Liste : colonne de groupe, agrégat seul (clé = son texte), ou expression (clé = alias, sinon EXPRn)
  const items = q.list.map((item, i): string => {
    if (item.kind !== 'expr') throw notGrouped("Liste du SELECT '*'");
    const e = item.expr;
    if (!item.alias && isAggregate(e)) {
      const a = aggregateOf(e as Extract<SqlExpr, { kind: 'call' }>, argKeys, shown);
      specs.set(a.text, a);
      return a.text;
    }
    if (e.kind === 'column' && !item.alias && !item.paren) {
      if (!groupColumns.includes(e.name)) throw notGrouped(`Liste du SELECT '${e.name}'`);
      return e.name;
    }
    const key = item.alias ?? `EXPR${i + 1}`;
    compile(e, key, stmt.texts.items[i]);
    return key;
  });

  // HAVING : une colonne hors GROUP BY et hors agrégat donne SQL0119
  let having: SqlExpr | undefined;
  if (stmt.having) {
    rewrite(stmt.having);
    having = substituteGroupExprs(stmt.having, groupExprs);
    checkHavingColumns(having, known, groupColumns);
  }

  // ORDER BY : numéro de colonne de la liste, agrégat, colonne de groupe, ou expression (clé cachée ORDERn, retirée après le tri)
  const order: OrderKey[] | undefined = stmt.orderBy?.map((term, at) => {
    const descending = term.descending;
    if (term.ordinal !== undefined) {
      const column = items[term.ordinal - 1];
      if (column === undefined) throw new SqlError(`ORDER BY ${term.ordinal} : numéro de colonne hors de la liste du SELECT`, -125, '42805');
      return { column, descending };
    }
    const e = term.expr;
    if (isAggregate(e)) {
      const a = aggregateOf(e as Extract<SqlExpr, { kind: 'call' }>, argKeys, shown);
      specs.set(a.text, a);
      return { column: a.text, descending };
    }
    if (e.kind === 'column') {
      if (known.size > 0 && !known.has(e.name)) throw new SqlError(`Colonne inconnue: ${e.name}`, -206, '42703');
      if (!groupColumns.includes(e.name)) throw notGrouped(`ORDER BY ${e.name}`);
      return { column: e.name, descending };
    }
    const key = `ORDER${hiddenKeys.length}`;
    hiddenKeys.push(key);
    compile(e, key, stmt.texts.orderBy?.[at] ?? '');
    return { column: key, descending };
  });

  const rows = runGroups({ table: q.table, rows: q.rows, hostVars, groupColumns, groupExprs, specs, placeholders, computed, hiddenKeys, order,
    having: having && (holder => compileWhereExpr(having!, stmt.havingText ?? '', holder, hostVars, q.tables, undefined, dmlResolver(q.tables, hostVars, ''))) });
  return { items, rows };
}
