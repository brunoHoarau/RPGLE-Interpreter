# SQL : UNION / INTERSECT / EXCEPT puis WITH

Branche `feat/sql-union-with`. Deux incréments, un commit chacun, banc de parité (`test/sql-union.test.js`, `test/sql-with.test.js`) et `npm run --silent check` vert.
Référence : `skills/sql-ref/0525-fullselect.txt` (set operators), `0528-common-table-expression.txt` (WITH). `parseSelect` ne change pas.

## Incrément 1 : UNION / INTERSECT / EXCEPT

Conception
- `Query` (`select-ast.ts`) : feuille `{select, sql, stmt}` ou `{setop, op, all, left, right, orderBy?, fetchFirst?}`.
- `select-parse-setop.ts` : `parseFullselect(sql)` découpe sur les mots de niveau 0, ouvre les parenthèses, INTERSECT avant UNION / EXCEPT, sinon gauche à droite.
  ORDER BY / FETCH FIRST en fin de texte portent sur le résultat combiné (nom de colonne ou ordinal) ; dans un opérande, seulement entre parenthèses.
- `select-query.ts` : `planStatement` = point d'entrée unique (SELECT simple par `planTreeSelect`, fullselect par `planQuery`) ; cache des arbres ; `parserOf` déplacé ici.
- `select-setop.ts` : chaque feuille est exécutée par `planTreeSelect` (portée externe passée à toutes), lignes combinées par position, doublons (NULL égaux, blancs de fin ignorés, première ligne gardée).
- Branchements : `planSelect`, `treeResolver` (sous-requêtes), dérivées (`select-parse-from.ts` : dérivée sans `select`), curseur (`FOR (` ou `FOR SELECT`), INSERT ... SELECT, verbe `(` = SELECT.

SQLCOD (la référence locale ne donne aucun message)
- -421 / 42826 nombre de colonnes ; -415 / 42825 types incompatibles (hypothèse sur les codes ; classe d'après les valeurs : nombre, caractère, date ; une colonne sans valeur non NULL n'est pas contrôlée).
- -208 / 42707 ORDER BY sur une colonne absente du résultat (hypothèse) ; -125 ordinal hors liste (existant) ; -104 ORDER BY / FETCH dans un opérande non parenthésé.

Refus explicites : EXCEPT ALL, INTERSECT ALL, VALUES, INTO hors du premier opérande, ORDER BY sur expression ou colonne qualifiée, tri sur une requête entre parenthèses qui n'est pas une opération ensembliste.

## Incrément 2 : WITH (expressions de table communes)

Conception
- En tête d'un SELECT de premier niveau, d'un curseur ou d'un INSERT ... SELECT seulement ; ailleurs (sous-requête, dérivée) : refusé.
- `WITH nom [(colonnes)] AS (fullselect) [, ...] fullselect` : analyse dans `select-parse-with.ts`, nœud `{ctes, body}` autour de la `Query`.
- Exécution (`select-with.ts`) : chaque CTE est évaluée une fois dans l'ordre, matérialisée dans une copie du contexte `tables` sous son nom (masque la table de même nom,
  comme `select-derived.ts` pour une dérivée), visible des CTE suivantes et de tout le corps (jointures, sous-requêtes, dérivées, opérandes d'UNION).
- `WITH UR|CS|RS|RR|NC` en fin de SELECT est inchangé (niveau d'isolation).

Refus : RECURSIVE, auto-référence ou référence cyclique, NOT DETERMINISTIC / DETERMINISTIC, SEARCH, CYCLE, WITH hors tête.
Erreurs : nombre de noms de colonnes différent (-158 / 42811, comme la dérivée), noms de colonnes dupliqués, nom de CTE en double (SQLCOD à confirmer : hypothèses signalées dans le code).

## Contrôles
`node scripts/check.js test/sql-*.test.js test/unsupported-sql-*.test.js` en cours de route, `npm run --silent check` une fois par incrément.
