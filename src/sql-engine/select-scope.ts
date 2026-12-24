// Résolution des noms d'un SELECT sur une seule source : qualifieur (alias de table), colonnes connues, ORDER BY.
// Une seule source : aucune ambiguïté possible (-203 viendra avec les jointures) ; un qualifieur autre que le nom exposé est -206.
import type { TableDefinition } from '../context';
import { childrenOf } from './expression';
import { tokenize } from './expression-tokens';
import type { SqlExpr } from './expression';
import type { OrderItem, SelectItem } from './select-ast';
import type { OrderKey } from './order';
import { getHostVariable, tableColumnNames } from './support';
import type { HostVariables } from './types';
import { SqlError } from './types';

// Nom exposé de la table : l'alias s'il y en a un (il masque le nom de la table), sinon le dernier segment du nom
export const exposedName = (name: string, alias?: string): string => (alias ?? name.replace(/^.*[./]/, '')).toUpperCase();

const checkQualifier = (qualifier: string, exposed: string): void => {
  if (qualifier !== exposed) throw new SqlError(`Qualifieur inconnu : ${qualifier}`, -206, '42703');
};

// Retire le qualifieur « exposé. » des colonnes (les sous-requêtes gardent leur texte : leurs références externes sont résolues plus tard)
export function stripQualifiers(e: SqlExpr, exposed: string): void {
  if (e.kind === 'column') {
    const m = /^([A-Za-z_][\w$#@]*)\.(.+)$/.exec(e.name);
    if (m) {
      checkQualifier(m[1], exposed);
      e.name = m[2];
    }
  }
  childrenOf(e).forEach(c => stripQualifiers(c, exposed));
}

// Texte d'une condition écrit sans le qualifieur « exposé. » des colonnes (pour les messages) ; les sous-requêtes gardent leur texte
export function unqualifiedText(text: string, exposed: string): string {
  const tokens = tokenize(text);
  const prefix = `${exposed}.`;
  const subqueryDepths: number[] = [];   // profondeur des parenthèses qui ouvrent une sous-requête
  let depth = 0;
  let out = '';
  let from = 0;
  tokens.forEach((t, i) => {
    if (t.kind === 'lparen') { depth++; if (tokens[i + 1]?.kind === 'word' && (tokens[i + 1] as { value: string }).value.toUpperCase() === 'SELECT') subqueryDepths.push(depth); }
    else if (t.kind === 'rparen') { if (subqueryDepths[subqueryDepths.length - 1] === depth) subqueryDepths.pop(); depth--; }
    else if (t.kind === 'word' && subqueryDepths.length === 0 && t.value.toUpperCase().startsWith(prefix) && t.start !== undefined) {
      out += text.slice(from, t.start);
      from = t.start + prefix.length;
    }
  });
  return out + text.slice(from);
}

export function stripItemQualifiers(item: SelectItem, exposed: string): void {
  if (item.kind === 'qualifiedStar') checkQualifier(item.qualifier, exposed);
  else if (item.kind === 'expr') stripQualifiers(item.expr, exposed);
}

// Colonne inconnue ou variable hôte non déclarée : erreur dès l'analyse
export function checkExpression(e: SqlExpr, known: Set<string>, hostVars: HostVariables): void {
  if (e.kind === 'column' && !known.has(e.name)) throw new Error(`Colonne inconnue: ${e.name}`);
  if (e.kind === 'host') getHostVariable(e.name, hostVars);
  childrenOf(e).forEach(c => checkExpression(c, known, hostVars));
}

// Termes d'ORDER BY : numéro de colonne de la liste, nom (colonne ou alias de la liste, dont les clés sont dans `known`), expression
export function orderKeys(order: OrderItem[], selected: string[], known: Set<string>): OrderKey[] {
  return order.map((term, index) => {
    const descending = term.descending;
    if (term.ordinal !== undefined) {
      const column = selected[term.ordinal - 1];
      if (column === undefined) throw new SqlError(`ORDER BY ${term.ordinal} : numéro de colonne hors de la liste du SELECT`, -125, '42805');
      return { column, descending };
    }
    if (term.expr.kind === 'column') {
      const column = term.expr.name;
      if (known.size > 0 && !known.has(column)) throw new SqlError(`Colonne inconnue: ${column}`, -206, '42703');
      return { column, descending };
    }
    return { column: `ORDER#${index}`, descending, expr: term.expr };
  });
}

// Liste : * (seul) ou colonnes dans l'ordre ; avec d'autres éléments, * et corr.* deviennent les colonnes de la table
export function expandList(items: SelectItem[], table: TableDefinition): SelectItem[] {
  const star = (i: SelectItem) => i.kind !== 'expr';
  if (items.length === 1 && star(items[0])) return [{ kind: 'star' }];
  return items.flatMap(i => star(i) ? tableColumnNames(table).map(name => ({ kind: 'expr' as const, expr: { kind: 'column' as const, name } })) : [i]);
}
