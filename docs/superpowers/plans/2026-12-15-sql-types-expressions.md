# SQL : types des expressions (précision, échelle, longueur)

Branche `feat/sql-types-expressions` (issue de `feat/audit-sql`). Références lues : `skills/sql-ref` 0160 (opérateurs arithmétiques, formules décimales), 0101 (types de résultat), 0105-0107 (constantes), 0082 (affectations numériques).

## Problème

L'évaluateur ne manipule que des valeurs JS (nombre, chaîne). Le type d'une expression (INTEGER, DECIMAL(p,s), CHAR(n)…) n'y existe pas ; il est posé au cas par cas avant l'évaluation (`annotateLengths` : `fixedLength` pour LENGTH, `hexType` pour HEX). Conséquences : `/`, `ROUND`, `CAST`, `CHAR`, `DEC`, `INTEGER`, `DIGITS`, le bourrage de `LEFT`/`RIGHT` sont refusés.

## Règles retenues (réf. 0160)

- Deux entiers (échelle 0) : calcul binaire, résultat INTEGER (BIGINT si un opérande l'est), le reste de la division est perdu (`7/2` = 3) ; dépassement : erreur.
- Entier et décimal : l'entier devient DECIMAL(p,0), p = 5 (SMALLINT), 11 (INTEGER), 19 (BIGINT), nombre de chiffres pour une constante.
- Décimaux, avec mp = 31 (63 si p ou p' > 31), ms = 31, mds = 0 :
  - `+` `-` : échelle max(s,s'), précision min(mp, max(p-s,p'-s') + max(s,s') + 1) ;
  - `*` : précision min(mp, p+p'), échelle min(ms, s+s') ;
  - `/` : échelle max(mds, min(ms, mp-(p-s+s'))), précision (p-s+s') + échelle.
- Un opérande flottant : calcul en double précision. `**` donne toujours un double.
- Constante (0105-0107) : entier sans point = INTEGER s'il tient dans un entier large, sinon BIGINT, sinon décimale ; décimale = avec point ou hors BIGINT, précision = tous les chiffres (zéros de tête et de fin compris), échelle = chiffres après le point ; `1.5E2` = DOUBLE. Un entier constant converti en décimal prend pour précision son nombre de chiffres (0160).
- Types de résultat de CASE, COALESCE, IN, UNION (0101) : INTEGER avec DECIMAL(w,x) donne DECIMAL(min(mp, x+max(w-x,11)), x) (5 pour SMALLINT, 19 pour BIGINT) ; deux décimaux : p = min(mp, max(x,z)+max(w-x,y-z)), s = max(x,z) ; REAL/DOUBLE : DOUBLE. Hors périmètre de l'incrément A.
- Affectation à un type numérique exact (0082) : partie fractionnaire **tronquée** (jamais arrondie) ; dépassement si un chiffre de la partie entière est perdu : erreur, ou avertissement si la variable hôte a un indicateur (non affectée, indicateur = -2). Un flottant assigné à un décimal passe par DECIMAL(63, 63-(p-s)) puis est tronqué.

## Conception

- `src/sql-engine/expr-type.ts` : type `SqlType` (smallint / int / bigint / dec(p,s) / double / char(n) / varchar(n) / inconnu) et `inferType(expr, ctx)` ; sources : colonnes (`TableDefinition`), variables hôtes (`hostVars.type`), littéraux.
- Passe `annotateTypes` posée là où se trouve `annotateLengths` (`select.ts`, `where.ts`) : chaque nœud reçoit `sqlType`. `fixedLength` et `hexType` en sont dérivés puis supprimés (migration en fin d'incrément A).
- Le lexer SQL garde le texte des littéraux numériques (`2.50` n'est plus que 2.5 aujourd'hui) pour en déduire précision et échelle.
- Un type **inconnu** (colonne sans type déclaré, sous-requête…) fait refuser les opérations qui en dépendent, comme aujourd'hui. Jamais de repli sur un type deviné.
- Limite assumée : valeurs en nombres JS, 15 chiffres significatifs (`exact()`). Un résultat qui exigerait davantage est refusé (ex. `10.0/3`, 30 décimales) ; arithmétique BigInt/décimale exacte = incrément ultérieur, hors périmètre.

## Incréments (un commit chacun, TDD, `npm run --silent check` entre chaque)

- **A. Socle** : `expr-type.ts`, annotation, littéraux typés ; migration de LENGTH/HEX ; `+ - *` typés ; division entière (`7/2` = 3, `-7/2` = -3) ; dépassement INTEGER (SQLCOD -802). Tests dans `test/sql-types-expressions.test.js`.
- **B. Division décimale** (refus au-delà de 15 chiffres), `MOD`, `SIGN`, `CEIL`/`CEILING`, `FLOOR`, `ROUND`, `TRUNCATE`, `POWER`/`SQRT` (double).
- **C. Conversions** : `CAST(x AS type)` (parser inclus), `CHAR`, `VARCHAR`, `INTEGER`/`INT`, `DEC`/`DECIMAL`, `DIGITS`, `FLOAT`/`DOUBLE` ; troncature et débordement selon 0082.
- **D. Chaînes typées** : bourrage de `LEFT`/`RIGHT`, `REPEAT`, `SPACE`, `STRIP`, `LENGTH` sur expressions, `CONCAT` (longueur du résultat).

Chaque incrément : lecture de la section de référence avant le premier test ; ce qui n'est pas documenté est refusé (message en français) avec un test `sql-*` de refus.

## À vérifier IBM i

SQLCOD exact du dépassement (-802 / 22003 supposés : la référence lue ne donne pas les codes) ; division par zéro (-801 / 22012 supposés, la référence dit seulement que le diviseur ne doit pas être nul) ; effet de `DECRESULT` : défaut seul supporté (mp 31, ms 31, mds 0).
