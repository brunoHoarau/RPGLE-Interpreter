# SELECT sur un arbre (AST) au lieu du découpage de texte

Date : 2026-12-20. Branche : `feat/sql-select-ast`. Statut : étapes 0 à 6b faites (2026-12-28), à fusionner sur demande. L'étape 6 a été scindée : 6a = INSERT/UPDATE/DELETE/HAVING sur l'arbre (avec en plus UPDATE SET = sous-requête et INSERT … SELECT) ; 6b = suppression de l'ancien chemin texte. `SELECT NULL` seul reste refusé explicitement.

## Pourquoi

Les expressions SQL ont un analyseur (`expression.ts`, AST). Les instructions, non : `planSelect` découpe le texte
(`findTopLevelWord`, `splitTail`), se rappelle sur du texte réécrit (DISTINCT, table dérivée), les jointures renomment les
colonnes en `S<rang>__COL` par expressions régulières (`rewriteRefs`), et une sous-requête corrélée est réexécutée après
substitution des valeurs externes dans son texte (`bindOuter`). Chaque nouvelle clause ou combinaison touche ces réécritures.
Refus actuels qui viennent de là : sous-requête corrélée dans une requête à plusieurs tables, `t.col` sur colonne USING, etc.

Sondage (2026-12-20) : `node-sql-parser` (mode DB2) lit 222 des 246 instructions de nos tests mais échoue sur les durées,
`POSITION … IN`, `OVERLAY … PLACING`, `NULLS FIRST`, `FETCH FIRST ROW ONLY`…, accepte bien plus que nous ne simulons et
serait la première dépendance d'exécution. Décision proposée : analyseur d'instructions maison, sans dépendance.

## Périmètre

- Dans : `SELECT` (liste, INTO, FROM, jointures, tables dérivées, WHERE, GROUP BY, HAVING, ORDER BY, DISTINCT, FETCH FIRST,
  sous-requêtes dans les expressions) et son utilisation par les curseurs (`cursor.ts`, `into.ts`).
- Hors : INSERT / UPDATE / DELETE (incréments suivants), UNION, WITH, LATERAL, OLAP, FOR UPDATE, OPTIMIZE FOR : restent refusés
  explicitement, avec les messages actuels ; l'arbre les rendra possibles ensuite.
- API publique inchangée : `planSelect`, `executeSelect`, `selectedColumns`, `SelectPlan`. Aucun test existant modifié
  (sauf ceux qui assertent un nom interne `S0__`, à lister en étape 4).

## Conception

Fichiers nouveaux sous `src/sql-engine/` (< 400 lignes chacun) :

| Fichier | Rôle |
|---|---|
| `select-ast.ts` | Types : `SelectStmt { distinct, items, into?, from, where?, groupBy?, having?, orderBy?, fetchFirst? }`, `FromItem` (table, dérivée, jointure), `SelectItem` (expression, `*`, `corr.*`, alias). |
| `select-parse.ts` | Descente récursive sur les jetons de `expression-tokens.ts` ; construit `SelectStmt`. Tout mot-clé non géré : `NotSupportedError` au même libellé qu'aujourd'hui. |
| `select-scope.ts` | Résolution des noms : sources (alias, colonnes, types), colonne qualifiée ou non, ambiguïté (-203), inconnue (-206), USING (colonne fusionnée), chaîne de portées pour les sous-requêtes corrélées. Plus de renommage `S0__`. |
| `select-run.ts` | Exécution : FROM (jointures INNER/LEFT/RIGHT/FULL/CROSS), WHERE, groupes, HAVING, tri, DISTINCT, FETCH. Réutilise `evaluate.ts`, `aggregate.ts`, `group.ts`, `order.ts`, `compare.ts` (déjà indépendants du texte pour l'essentiel). |

Points de conception :
1. **Partage des jetons.** `parseExpression(text)` retokenise ; il faut `parseExpressionAt(tokens, pos)` renvoyant l'arbre et la
   nouvelle position, pour que l'analyseur d'instructions et celui d'expressions avancent sur le même flux.
2. **Sous-requêtes.** `Subquery` porte aujourd'hui `{ sql: texte, values?, bind? }`. Elle portera aussi `select: SelectStmt` ;
   `values` / `bind` restent (calculés à partir de l'arbre). Une corrélée devient une exécution avec la portée externe en
   paramètre, sans toucher au texte. Le champ `sql` disparaît en étape 5.
3. **Lignes.** Une ligne jointe est un tableau de lignes de sources (une par alias) ; la résolution produit `(rang, colonne)`
   une seule fois, à la compilation. Les valeurs date/heure typées (colonnes `date`…) viennent du type de la source.
4. **Fidélité.** SQLCOD / SQLSTATE, messages de refus et ordre d'évaluation (ternaire, court-circuit) ne changent pas.

## Étapes (une branche par étape, fusion sur demande, suite verte à chaque fin)

Chaque étape : tests rouges d'abord, puis code, puis `npm run --silent check`. Les deux chemins (texte et arbre) coexistent
jusqu'à l'étape 6 : une instruction que l'arbre ne couvre pas encore passe par l'ancien chemin, donc rien ne régresse.

- **0. Préparation.** Découper `expression.ts` (398/400 lignes) en `expression-parse*.ts` ; ajouter `parseExpressionAt`.
  Test : toute la suite SQL actuelle reste verte, aucun changement de comportement.
- **1. Analyseur.** `select-ast.ts` + `select-parse.ts`. Test `test/sql-select-ast.test.js` : structure produite (liste, alias,
  jointures imbriquées, ordinal ORDER BY, `corr.*`) ; **corpus** : tous les `SELECT` extraits des tests (~140) doivent donner un
  arbre ou le refus attendu. Cas que le texte gère mal : mot-clé dans une chaîne ou un alias (`'FROM'`, `"WHERE"`), parenthèses imbriquées.
- **2. Table seule.** `select-scope.ts` (une source) + `select-run.ts` : WHERE, expressions de liste, ORDER BY (alias, ordinal,
  expression), DISTINCT, FETCH FIRST, INTO, curseurs. Banc différentiel jetable (`scripts/`, non committé) : exécute chaque SELECT
  du corpus sur les deux chemins et compare lignes, SQLCOD, messages.
- **3. Groupes.** GROUP BY (colonnes et expressions), HAVING, agrégats dans la liste et ORDER BY, DISTINCT dans les agrégats.
  Adapter `group.ts` / `group-expression.ts` pour recevoir des expressions déjà analysées (suppression de `rewrite` par texte).
- **4. Jointures.** Portée à plusieurs sources, ON / USING, jointures externes, `corr.*`, `SELECT *`. Retrait de `join-rows.ts`
  (`rewriteRefs`, `internalName`, `explainNames`). Lever : « `t.col` sur colonne USING », « `corr.*` avec USING »,
  « SELECT * avec plusieurs jointures USING » si la portée les rend simples ; sinon les garder refusés, testés.
- **5. Sous-requêtes et dérivées.** Scalaire, IN, EXISTS, ANY/ALL, ligne (`(a,b) IN (SELECT …)`), tables dérivées, corrélées par
  portée. Retrait de `bindOuter` et de `materializeDerived`. Lever : « sous-requête corrélée dans une requête à plusieurs tables ».
- **6. Nettoyage.** Retrait de l'ancien chemin (`splitTail`, `findTopLevelWord` pour SELECT, `text.ts` s'il n'a plus d'usage),
  mise à jour de la carte du code dans `CLAUDE.md`, contrôle `grep` : plus de découpage de clause par expression régulière.

## Critères d'acceptation

- La suite complète passe sans modification de test (hors liste de l'étape 4) ; `check-size` vert.
- Banc différentiel : zéro écart sur le corpus aux étapes 2 à 5.
- Nouveaux tests montrant ce que le texte ne savait pas faire : corrélée en jointure, mot-clé dans une chaîne, sous-requête
  dans une table dérivée dans une jointure.
- Aucune nouvelle dépendance ; messages de refus en français inchangés.

## Risques

- **Régression silencieuse** (ordre des lignes, ternaire, blancs de fin) : parade = banc différentiel + chemins coexistants.
- **Taille des fichiers** (limite 400) : découpe prévue dès l'étape 0 ; pas de fichier unique pour tout l'exécuteur.
- **Coût d'exécution** des corrélées (une exécution par ligne externe, comme aujourd'hui) : inchangé, pas d'optimisation ici.
- **Charge machine** : le contrôle complet a déjà été tué pour manque de mémoire ; lancer le complet seulement en fin d'étape,
  tests ciblés (`node scripts/check.js test/sql-*.test.js`) entre-temps.

## Découpage du travail

Conception et arbitrage : session principale (opus). Implémentation d'une étape spécifiée : sous-agent sonnet, avec ce plan et la
liste des fichiers de l'étape. Pas de relecture finale par modèle ; relecture ciblée sur la fidélité (ternaire, ordre) seulement.
