// Types de l'arbre des expressions SQL (produit par expression.ts, parcouru par evaluate.ts, length.ts, etc.).
import type { DataTypeNode } from '../types';
import type { DateTimeKind } from '../datetime';
import type { DurationUnit } from './datetime-arithmetic';
import type { SqlType } from './expr-type';

export type SqlExpr =
  | { kind: 'literal'; value: string | number | null; numText?: string }   // numText : texte d'un littéral numérique (précision et échelle)
  | { kind: 'column'; name: string; sqlType?: SqlType; dateKind?: DateTimeKind }   // dateKind : colonne DATE/TIME/TIMESTAMP, lue comme valeur date/heure
  | { kind: 'host'; name: string; sqlType?: SqlType }   // sqlType : type posé avant l'évaluation (length.ts)
  | { kind: 'unary'; op: '+' | '-'; operand: SqlExpr }
  | { kind: 'binary'; op: string; left: SqlExpr; right: SqlExpr }   // + - * / || = <> != < > <= >= and or
  | { kind: 'not'; operand: SqlExpr }
  | CallExpr
  | { kind: 'isNull'; operand: SqlExpr; negated: boolean }
  | { kind: 'truthTest'; operand: SqlExpr; value: boolean; negated: boolean }   // IS [NOT] TRUE|FALSE (ON|OFF) : jamais inconnu, NULL compte comme « ni vrai ni faux »
  | { kind: 'labeled'; operand: SqlExpr; unit: DurationUnit }   // durée étiquetée : 2 MONTHS, seulement à droite ou à gauche d'un + ou -
  | { kind: 'row'; items: SqlExpr[] }   // valeur de ligne (a, b) : seulement comme opérande d'un prédicat (rowCompare, rowIn)
  | { kind: 'rowCompare'; op: string; left: SqlExpr[]; right: SqlExpr[] }
  | { kind: 'rowIn'; items: SqlExpr[]; rows: SqlExpr[][]; negated: boolean; sub?: Subquery }   // rows vide quand sub est présent
  | { kind: 'distinct'; left: SqlExpr; right: SqlExpr; negated: boolean }   // IS [NOT] DISTINCT FROM : jamais inconnu, deux nuls sont égaux
  | { kind: 'like'; operand: SqlExpr; pattern: SqlExpr; escape?: SqlExpr; negated: boolean }
  | { kind: 'in'; operand: SqlExpr; list: SqlExpr[]; negated: boolean; sub?: Subquery }   // list vide quand sub est présent
  | { kind: 'subquery'; sub: Subquery }                                                      // sous-requête scalaire
  | { kind: 'exists'; sub: Subquery }
  | { kind: 'quantified'; op: string; quant: 'ANY' | 'ALL'; left: SqlExpr; sub: Subquery }
  | { kind: 'between'; operand: SqlExpr; low: SqlExpr; high: SqlExpr; negated: boolean }
  | { kind: 'case'; operand?: SqlExpr; whens: { when: SqlExpr; then: SqlExpr }[]; else?: SqlExpr };   // CASE recherché (sans operand) ou simple

// Sous-requête non corrélée : texte conservé tel quel, exécuté une fois par subquery.ts qui remplit `values` (première colonne, ou une valeur par ligne pour EXISTS)
export type Subquery = { sql: string; wide?: boolean; values?: any[]; bind?: (row: any) => (string | number | boolean | null)[] };   // bind : sous-requête corrélée, recalculée pour chaque ligne externe

export type CallExpr = { kind: 'call'; name: string; args: SqlExpr[]; trimMode?: 'BOTH' | 'LEADING' | 'TRAILING'; trimChar?: SqlExpr; hexType?: DataTypeNode; star?: true; distinct?: true; argText?: string; castType?: SqlType };
