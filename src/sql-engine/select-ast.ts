// Arbre d'une instruction SELECT (produit par select-parse.ts). Les expressions sont des SqlExpr (expression-types.ts) ;
// les sous-requêtes à l'intérieur d'une expression restent pour l'instant du texte (Subquery { sql }).
import type { SqlExpr } from './expression-types';
import type { IntoTarget } from './into';

export type SelectItem =
  | { kind: 'star' }                                    // *
  | { kind: 'qualifiedStar'; qualifier: string }        // corr.* (qualifier en majuscules)
  | { kind: 'expr'; expr: SqlExpr; alias?: string };    // alias en majuscules

export type JoinType = 'INNER' | 'LEFT' | 'RIGHT' | 'FULL' | 'CROSS';   // la virgule entre deux tables est une jointure CROSS

export type FromItem =
  | { kind: 'table'; name: string; alias?: string }     // name tel qu'écrit (schema.table ou schema/table, sans blancs)
  | { kind: 'derived'; select: SelectStmt; alias: string; columns?: string[] }   // (SELECT ...) corr [(col, ...)]
  | { kind: 'join'; type: JoinType; left: FromItem; right: FromItem; on?: SqlExpr; using?: string[] };

// Terme d'ORDER BY : numéro de colonne de la liste (ordinal) ou expression (un nom nu est une colonne ou un alias, résolu plus tard)
export type OrderItem = { descending: boolean } & ({ ordinal: number; expr?: undefined } | { expr: SqlExpr; ordinal?: undefined });

export interface SelectStmt {
  distinct: boolean;
  items: SelectItem[];
  into?: IntoTarget[];
  from: FromItem;
  where?: SqlExpr;
  groupBy?: SqlExpr[];
  having?: SqlExpr;
  orderBy?: OrderItem[];
  fetchFirst?: number;      // FETCH FIRST [n] ROW[S] ONLY (1 sans nombre)
  options?: string[];       // fin sans effet ici : FOR READ ONLY, FOR FETCH ONLY, OPTIMIZE FOR n ROWS, WITH NC|UR|CS|RS|RR (texte normalisé)
}

// Précisions de forme que l'arbre ne porte pas (hors structure, donc hors comparaison des arbres) : lues par l'exécution
//   élément : noAs (alias écrit sans AS), paren (colonne seule entre parenthèses : calculée, donc sans nom de colonne) ;
//   instruction : whereText (texte de la condition WHERE, pour les messages)
export interface SelectNotes { noAs?: true; paren?: true; whereText?: string }
export const selectNotes = new WeakMap<object, SelectNotes>();
