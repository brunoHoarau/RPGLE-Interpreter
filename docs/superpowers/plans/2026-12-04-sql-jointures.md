# SQL : jointures, alias de table, `corr.*` — périmètre et plan

Branche : `feat/sql-jointures`. Spec : `Downloads/normes_ibm_i_db2_for_i_jointures_join_alias_de_table_corr.md`.

## Périmètre

**Inclus** (SELECT, SELECT INTO, curseurs) :
- `FROM t [AS] alias`, `FROM schema.t alias` ; l'alias masque le nom de la table (`CLIENT.NOM` refusé si `CLIENT C`).
- `[INNER] JOIN … ON`, `LEFT [OUTER] JOIN … ON`, `CROSS JOIN`, `FROM a, b`, enchaînement de gauche à droite.
- `corr.col`, colonne nue résolue statiquement, `corr.*`, `*` multi-tables (les deux `ID` conservés), mélange `corr.*, expr`.
- `ON` évalué pendant la jointure, `WHERE` après ; `ORDER BY corr.col`.
- Erreurs : nom exposé en double, qualifieur inconnu, colonne inconnue, colonne ambiguë (vérification statique).

**Optionnel si le coût est faible** : `RIGHT [OUTER] JOIN` (LEFT avec côtés permutés).

**Refusés explicitement** (`NotSupportedError`) : `FULL JOIN`, `EXCEPTION JOIN`, `NATURAL JOIN`, `USING`, jointure entre parenthèses, sous-requête dans FROM, agrégats/GROUP BY/HAVING sur une jointure (restent mono-table), `UPDATE/DELETE … JOIN`.

## Conception

Les lignes actuelles sont plates (`{COL: valeur}`) : impossible d'y mettre deux `ID`.
Approche retenue : **lignes composites internes à clés qualifiées** `ALIAS.COL`.
- Nouveau `src/sql-engine/join.ts` : analyse du FROM (sources `{table, exposed}`, arbre de jointures), unicité des noms exposés, produit les lignes composites (colonnes absentes d'un LEFT = `null`), résolution `corr.col` / colonne nue (ambiguïté), expansion de `*` et `corr.*`.
- `expression.ts` : un identifiant `a.b` devient un nœud colonne qualifié (aujourd'hui point non reconnu).
- `select.ts` / `planSelect` : si le FROM n'est pas « une table nue », passer par `join.ts` ; la liste devient une suite de colonnes positionnelles (clé interne + nom affiché) pour que `*` garde deux `ID`. Chemin mono-table inchangé (zéro régression).
- `where.ts`, `order.ts`, `cursor.ts`, INTO : consomment les clés qualifiées via la même résolution.

## Étapes (TDD, un fichier de test `test/sql-jointures*.test.js`, ≤ 380 lignes chacun)

1. Alias seul : `FROM t [AS] a`, ombrage, `a.col` en liste/WHERE/ORDER BY.
2. INNER JOIN / `FROM a, b` / CROSS JOIN, `corr.col`, ambiguïté et erreurs statiques.
3. LEFT JOIN, ON vs WHERE (`WHERE t2.col IS NULL`), NULL de complément.
4. `*` et `corr.*`, mélange avec expressions, interdiction `C.* AS X`.
5. Curseurs + INTO sur jointure ; refus FULL/EXCEPTION/NATURAL/agrégats (`test/unsupported-sql-jointures.test.js`).
6. (optionnel) RIGHT JOIN.

Contrôle final : `npm run --silent check`.

## Points à trancher (hors doc)

- SQLCODE colonne ambiguë : -203 (SQLSTATE 42702) — à confirmer ; colonne inconnue : -206 ; aujourd'hui le moteur lève une `Error` simple (« Colonne inconnue »).
- SQLCODE de nom exposé en double : -199/-504 à vérifier ; à défaut, `SqlError` sans code inventé.
- Colonne nue d'un `*` multi-tables dans `SELECT INTO` : alignement positionnel (comme IBM).
