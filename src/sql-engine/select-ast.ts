// Arbre d'une instruction SELECT (produit par select-parse.ts). Les expressions sont des SqlExpr (expression-types.ts) ;
// les sous-requêtes à l'intérieur d'une expression restent pour l'instant du texte (Subquery { sql }).
import type { SqlExpr } from './expression-types';
import type { IntoTarget } from './into';

export type SelectItem =
  | { kind: 'star' }                                    // *
  | { kind: 'qualifiedStar'; qualifier: string }        // corr.* (qualifier en majuscules)
  | { kind: 'expr'; expr: SqlExpr; alias?: string; noAs?: string; paren?: true };    // alias en majuscules ; noAs : texte de l'élément quand l'alias est écrit sans AS ; paren : colonne seule entre parenthèses (calculée, donc sans nom de colonne)

export type JoinType = 'INNER' | 'LEFT' | 'RIGHT' | 'FULL' | 'CROSS';   // la virgule entre deux tables est une jointure CROSS

export type FromItem =
  | { kind: 'table'; name: string; alias?: string }     // name tel qu'écrit (schema.table ou schema/table, sans blancs)
  | { kind: 'derived'; select?: SelectStmt; alias: string; columns?: string[]; sql: string }   // (SELECT ...) corr [(col, ...)] ; sql : texte du SELECT intérieur (réanalysé avec ses propres colonnes connues) ; select absent pour un fullselect (UNION, INTERSECT, EXCEPT)
  | { kind: 'join'; type: JoinType; left: FromItem; right: FromItem; on?: SqlExpr; using?: string[]; paren?: true };   // paren : jointure écrite entre parenthèses

// Terme d'ORDER BY : numéro de colonne de la liste (ordinal) ou expression (un nom nu est une colonne ou un alias, résolu plus tard)
export type OrderItem = { descending: boolean } & ({ ordinal: number; expr?: undefined } | { expr: SqlExpr; ordinal?: undefined });

export interface SelectStmt {
  distinct: boolean;
  items: SelectItem[];
  into?: IntoTarget[];
  from: FromItem;
  where?: SqlExpr;
  texts: { items: string[]; groupBy?: string[]; orderBy?: string[] };   // texte écrit de chaque élément de la liste, du GROUP BY et de l'ORDER BY (sans alias ni sens de tri), pour les messages
  unsupportedFrom?: string; // refus de l'exécution pour la forme du FROM (jointure entre parenthèses ou imbriquée à droite) : libellé
  whereText?: string;       // texte de la condition WHERE tel qu'écrit (pour les messages)
  havingText?: string;      // texte de la condition HAVING tel qu'écrit (pour les messages)
  groupBy?: SqlExpr[];
  having?: SqlExpr;
  orderBy?: OrderItem[];
  fetchFirst?: number;      // FETCH FIRST [n] ROW[S] ONLY (1 sans nombre)
  options?: string[];       // fin sans effet ici : FOR READ ONLY, FOR FETCH ONLY, OPTIMIZE FOR n ROWS, WITH NC|UR|CS|RS|RR (texte normalisé)
}

// Fullselect : un SELECT (feuille, avec son texte pour l'exécuter par le chemin habituel) ou une opération ensembliste (select-parse-setop.ts).
// ORDER BY / FETCH FIRST d'une opération portent sur son résultat : nom de colonne (majuscules) ou ordinal.
export type SetOrderItem = { descending: boolean; ordinal?: number; name?: string };
export type Query =
  | { kind: 'select'; sql: string; stmt: SelectStmt }
  | { kind: 'setop'; op: 'UNION' | 'INTERSECT' | 'EXCEPT'; all: boolean; left: Query; right: Query; orderBy?: SetOrderItem[]; fetchFirst?: number };

// WITH nom [(colonnes)] AS (fullselect) [, ...] fullselect : texte de chaque CTE (noms en majuscules) et du fullselect qui les suit (select-parse-with.ts)
export interface WithQuery { ctes: { name: string; columns?: string[]; sql: string }[]; body: string }
