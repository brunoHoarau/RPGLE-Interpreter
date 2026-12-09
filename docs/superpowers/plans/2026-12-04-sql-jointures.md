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

## Réalisé (branche feat/sql-jointures)

Étapes 1 à 5 faites, plus RIGHT JOIN (fichiers : `src/sql-engine/join.ts` alias, `join-rows.ts` lignes composites).
Tests : `sql-jointures-{alias,inner,externes,etoile,curseurs}` et `unsupported-sql-jointures`.

Écarts avec le plan initial :
- COUNT/SUM/GROUP BY/HAVING sur jointure **supportés** (le SELECT s'exécute sur la table virtuelle des lignes jointes) ; seul DISTINCT est refusé.
- Un alias `AS` de la liste prime sur une colonne ambiguë dans ORDER BY.

Codes SQL (vérifiés dans les notes IBM) : -203/42702 colonne ambiguë ; -206/42703 colonne ou qualifieur inconnu (y compris nom masqué par un alias) ;
-212/42712 nom de corrélation en double ; -104/42601 `corr.*` hors élément entier de la liste ; -811 et -305 inchangés pour SELECT INTO.

Limites connues : FROM schema.table refusé ; messages d'erreur : les clés internes `S<rang>__COL` sont retraduites en `ALIAS.COLONNE` (`explainNames`) ;
l'ordre des lignes sans ORDER BY suit la boucle imbriquée (Db2 ne garantit aucun ordre).
