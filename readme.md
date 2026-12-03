# RPGLE Interpreter pour VS Code

Extension VS Code qui analyse et exécute du **RPGLE free form** directement dans l'éditeur, sans compilation ni accès à un IBM i. Les données SQL sont simulées à partir de fichiers JSON.

## Utilisation

Ouvrez un fichier `.rpgle`, puis :

| Action | Comment |
|---|---|
| Exécuter le programme | `Ctrl+Shift+R`, ou clic droit → **RPGLE: Exécuter le code** |
| Valider la syntaxe | Clic droit → **RPGLE: Valider la syntaxe** |
| Voir les erreurs de syntaxe | Soulignées en rouge pendant la frappe |

Le résultat (messages `DSPLY`, statut des requêtes SQL, erreurs) s'affiche dans le canal de sortie **RPGLE Output**.

```rpgle
**free
dcl-s total packed(7:2) inz(0);
dcl-s i int(5);

for i = 1 to 5;
  total = total + i;
endfor;

dsply 'Total : ' + %char(total);   // Total : 15.00
return;
```

## Données SQL simulées

Les requêtes `exec sql` travaillent sur des tables décrites dans `context/tables.json`. Le dossier `context/` est cherché :

1. à la racine du dossier de workspace qui contient le fichier exécuté ;
2. sinon, à côté du dossier parent du fichier (par exemple `fichiers_test/../context`).

Deux formats sont acceptés pour chaque table :

```json
{
  "CUSTOMERS": [
    { "ID": 1, "NAME": "Dupont", "CITY": "Paris", "BALANCE": 1500.50 }
  ],
  "ORDERS": {
    "schema": { "ID": "INT", "AMOUNT": "DECIMAL(9,2)" },
    "data": [ { "ID": 1, "AMOUNT": 99.90 } ]
  }
}
```

Les données sont rechargées depuis le fichier à chaque exécution : les `INSERT`, `UPDATE` et `DELETE` ne modifient pas `tables.json`.

## Programmes appelés

Un appel de programme déclaré par `dcl-pr … extpgm('NOM')` est résolu dans cet ordre :

1. **Bouchon** de `NOM` dans `context/programs.json` (voir ci-dessous) : il est prioritaire, pour isoler le programme testé ;
2. **Source local** `NOM.rpgle` ou `NOM.sqlrpgle`, cherché dans le dossier du programme exécuté (sans tenir compte de la casse) : il est exécuté réellement ;
3. sinon, échec comme un programme introuvable sur IBM i (statut **00211**).

Quand le source est exécuté :

- ses paramètres d'entrée (`dcl-pi` principal) reçoivent les valeurs de l'appelant, **par référence** : ce que le programme appelé y écrit revient chez l'appelant, sauf pour un paramètre `CONST` ou `VALUE` du prototype ;
- il a ses propres variables globales et ses `DSPLY` apparaissent dans la sortie à leur place ;
- une erreur RPG qu'il n'intercepte pas remonte chez l'appelant avec le statut **00202**, interceptable par `MONITOR`.

Un programme qui attend des paramètres ne peut pas être lancé directement : exécutez le programme qui l'appelle.

### Bouchons

Un programme ou une procédure externe (`extproc('NOM')`) peut être simulé dans `context/programs.json`, en nommant les paramètres comme dans le `dcl-pr` :

```json
{
  "VOTRE_PGM": {
    "calls": [
      { "when": { "Entree_Param1": "VALIDE" }, "set": { "Sortie_Resultat": 1500.50 } },
      { "error": "Paramètre invalide" }
    ]
  }
}
```

- Le **premier cas** dont toutes les conditions `when` correspondent s'applique (un cas sans `when` correspond toujours).
- `set` renvoie des paramètres à l'appelant (pas les paramètres `CONST` ou `VALUE`), convertis à leur type.
- `return` donne la valeur de retour d'une procédure externe.
- `error` simule un échec du programme appelé : erreur de statut **00202**, interceptable par `MONITOR`.
- Sans bouchon, l'appel échoue comme un programme introuvable sur IBM i : statut **00211**.
- Chaque appel est tracé dans la sortie, avec les valeurs envoyées : `[APPEL] VOTRE_PGM(Entree_Param1='VALIDE', Sortie_Resultat=0) (bouchon)`.

Toute erreur interceptée par `MONITOR` est aussi tracée, comme dans l'historique du travail : `[JOBLOG] Division par zéro (RNX0102) - interceptée par MONITOR`.

Un prototype sans `extpgm` ni `extproc` appelle la procédure `dcl-proc` du même nom si elle existe dans le source, sinon le bouchon portant son nom.


Tout ce qui n'est pas listé ici est **refusé dès l'analyse**, avec la ligne et un message « pas encore supporté par l'interpréteur » (soulignement rouge dans l'éditeur) : un programme qui s'exécute ici n'a rien sauté en silence. Exception : les types incompatibles (texte + nombre sans `%CHAR`, condition qui n'est pas un indicateur, nombre affecté à un texte…) ne sont détectés qu'à l'exécution de la ligne, avec le message « types incompatibles », comme le compilateur IBM i les refuserait.


- **Déclarations** : `ctl-opt` (options ignorées, sauf `DATFMT`/`TIMFMT` : seul `*ISO` est accepté), `dcl-s`, `dcl-c`, `dcl-ds` qualifiées (`ds.champ`) ou non qualifiées (champs utilisables directement), champs insensibles à la casse ; `POS(n)` sur un champ de DS (des champs qui se chevauchent sont refusés) ; un nom peut être un mot de type (`dcl-s zoned zoned(4:0);`)
- **Types** : `char(n)` à longueur fixe, `varchar(n)`, `int`/`uns(3|5|10|20)`, `packed`/`zoned(p:d)`, `ind`, `date`, `time`, `timestamp` (voir ci-dessous). Troncature à l'affectation et dépassement de capacité (RNX0103) comme en RPG
- **Expressions** : priorités RPG (`OR` < `AND` < `NOT` < comparaisons < `+ -` < `* /` < `**` < signe), comparaison des chaînes sans tenir compte des blancs de fin, dans l'ordre EBCDIC 297 d'IBM i (minuscules avant majuscules avant chiffres) pour `<`, `>`, `%LOOKUP` et `SORTA` ; `AND` et `OR` n'évaluent l'opérande droit que si nécessaire (`if i > 0 and t(i) = 1;` est sûr avec `i = 0`)
- **Affectation** : `x = …`, `EVAL x = …` (sans extenseur), opérateurs composés `+=`, `-=`, `*=`, `/=`, `**=` (`total += montant;`, `texte += 'x';`, `d += %days(1);`), indicateurs `*INLR` et `*IN01` à `*IN99`, valeurs `*ON`, `*OFF`, `*BLANK(S)`, `*ZERO(S)` (`*BLANK(S)`/`*ZERO(S)` vers un `varchar` ou un indicateur : pas encore supporté) ; types contrôlés comme par le compilateur (un texte ne reçoit pas un nombre, utilisez `%CHAR` ; un nombre ne reçoit pas un texte, utilisez `%INT`/`%DEC`) ; `*ZEROS` remplit un `char` de zéros ; affecter une constante `dcl-c` ou un paramètre `CONST` est refusé
- **Contrôle** : `IF`/`ELSEIF`/`ELSE`, `SELECT`/`WHEN`/`OTHER`, `DOW`, `DOU`, `FOR … TO|DOWNTO … BY`, `LEAVE`, `ITER`, `RETURN`, `MONITOR`/`ON-ERROR` avec codes de statut (`on-error 00102 : 00103;`, `*PROGRAM`, `*FILE`, `*ALL`). Seules les erreurs d'exécution RPG (division par zéro 00102, dépassement 00103, conversion 00105, date/heure invalide 00112, date hors limites 00113) sont interceptées
- **Procédures** : `dcl-proc`/`dcl-pi`, paramètres par référence (une variable du même type exact est exigée, sinon refus comme le compilateur : ni littéral, ni expression, ni constante, ni paramètre `CONST`), `VALUE`, `CONST`, `OPTIONS(*NOPASS)`, variables locales, récursion, appel dans une expression, `CALLP`, prototypes `dcl-pr` (`EXTPGM`, `EXTPROC`, paramètres sans nom `*N`, voir les bouchons ci-dessus)
- **SQL embarqué** : `SELECT … INTO`, `INSERT … VALUES`, `UPDATE`, `DELETE` ; clause `WHERE` avec `AND`/`OR`/`NOT`, parenthèses, `IS [NOT] NULL` ; variables hôtes, y compris un champ de structure de données (`:ds.champ`) ; valeurs calculées dans `SET` et `VALUES` (`set solde = solde + :montant`, avec `+ - *`, parenthèses, `NULL`, colonnes de la ligne) ; `UPDATE` sans `WHERE` ; `SQLCOD` et `SQLSTT`. Les vraies erreurs SQL donnent un `SQLCOD` négatif et le programme continue : table inconnue, colonne inconnue, colonne en double, nombre de valeurs différent du nombre de colonnes, valeur NULL ramenée dans une variable hôte sans indicateur (`SQLCOD` -305, `SQLSTT` 22002 : aucune variable n'est affectée), `INSERT` ou `UPDATE` qui créerait une clé en double dans une table `"unique"` (`SQLCOD` -803, `SQLSTT` 23505 : rien n'est modifié). Une variable hôte `varchar` garde ses blancs de fin, ceux d'une variable `char` sont retirés. Tout le reste est « pas encore supporté » et arrête le programme : instructions `SET`, `VALUES … INTO`, `COMMIT`, `ROLLBACK`, `CALL`, `WITH`, `INSERT … SELECT` ; jointures, alias, `DISTINCT` ; dans `WHERE` et dans la liste du `SELECT`, `IN`, `BETWEEN`, `LIKE`, fonctions (`COUNT(*)`, `UPPER`…), `CURRENT_DATE` et autres registres spéciaux ; commentaires SQL ; division, fonctions SQL, sous-requêtes dans `SET` ; résultat de calcul de 15 chiffres ou plus ; `%DEC(x : p : d)` dont la partie entière dépasse `p - d` chiffres ; littéraux `.5` ; `SELECT … INTO` d'une structure de données entière (nommez les champs) ; `UPDATE`/`INSERT` sur une table vide sans colonnes déclarées (déclarez `columns` dans `context/tables.json`)
- **Agrégats SQL (DB2 for i, sans `GROUP BY`)** : `count(*)`, `count(col)`, `sum(col)`, `avg(col)`, `min(col)`, `max(col)` dans la liste d'un `select … into` ou d'un curseur (que des agrégats : une colonne en plus donne `-122` / 42803). Le résultat est toujours **une ligne**, même sur un ensemble vide : `count` vaut 0 (`SQLCOD` 0), les autres valent NULL, donc `-305` / 22002 dans `select … into` sans indicateur. NULL ignorés (`count(col)`, `sum`, `min`, `max`) ; `sum` exact en décimal ; `min`/`max` de texte en ordre EBCDIC. `avg` : entier tronqué vers zéro pour une colonne `INT` déclarée dans `schema` ; refusé sur `DECIMAL`, flottant ou colonne sans type déclaré (échelle du résultat DB2 for i non vérifiée). Erreurs : `-206` colonne inconnue, `-402` agrégat numérique sur du texte, `-104` `sum(*)`. Refusés : `distinct`, une expression en argument.
- **`GROUP BY` et `HAVING` (DB2 for i)** : `select cat, count(*), sum(qte) from t where … group by cat [, col…] [having count(*) > 1 and sum(qte) >= :mini] [order by …] [fetch first n rows only]`. Une ligne par groupe ; les NULL forment un seul groupe, les blancs de fin d'un `char` sont ignorés ; aucun groupe sur un ensemble vide (`SQLCOD` 100), alors que sans `group by` il y a toujours une ligne. Un `having` sans `group by` forme un groupe unique (la ligne n'existe que si la condition est vraie). `order by` sur une colonne du `group by`, un agrégat (`order by count(*) desc`) ou un numéro de colonne ; sans `order by`, les groupes sortent par colonnes de groupe croissantes en ordre EBCDIC (ordre non garanti par DB2 for i : écrivez `order by`). Erreurs : `-122` / 42803 une colonne de la liste ou du `order by` hors `group by` (ou avec un agrégat sans `group by`), `-119` / 42803 une colonne de `having` hors `group by`, `-206` colonne inconnue, `-125` numéro de colonne d'`order by` hors liste. Refusés : `group by` sur une expression ou un numéro, `distinct`, jointures.
- **Curseurs SQL** : `exec sql declare c1 cursor [with hold] for select … [for read only]` (lu à la compilation, même dans une procédure ; nom unique dans le programme), `open c1` (variables hôtes lues à l'ouverture, résultat **figé** : les modifications suivantes de la table ne sont pas vues), `fetch [next] [from] c1 into :a, :b` ou `into :ds` (les sous-zones de la DS reçoivent les colonnes dans l'ordre), `close c1`. `SQLCOD` 100 / `SQLSTT` 02000 en fin de données (les `fetch` suivants restent à 100) ; `-501` (24501) curseur non ouvert, `-502` (24502) déjà ouvert, `-313` nombre de variables, `-305` NULL sans indicateur ; un curseur non déclaré ou déclaré deux fois arrête le programme. `ORDER BY` (colonnes ou numéros, `asc`/`desc`, plusieurs colonnes ; texte en ordre EBCDIC, NULL en dernier ; un texte avec accents est refusé) et `fetch first n rows only` valent aussi pour `select … into`. Refusés : `scroll`, `sensitive`/`insensitive`, `for update`, `fetch prior/first/last/absolute/relative`, `where current of`, `open … using`.
- **Fonctions intégrées** : `%len`, `%trim`, `%triml`, `%trimr`, `%subst`, `%scan`, `%replace`, `%check`, `%upper`, `%lower`, `%char`, `%int`, `%dec`, `%abs`, `%max`, `%min`, `%rem`, `%div`, `%status` (aussi sans parenthèses : `if %status = 1211;`), `%date`, `%time`, `%timestamp`, `%years`, `%months`, `%days`, `%hours`, `%minutes`, `%seconds`, `%mseconds`, `%diff`, `%subdt`, `%editc(valeur : code)` (codes `1`-`4`, `A`-`D`, `J`-`Q`, `X`, `Y`, `Z` ; 3e argument refusé), `%elem`, `%lookup`
- **Tableaux** : `dcl-s t int(10) dim(n);` (`n` littéral ou constante, `INZ` appliqué à chaque élément) et `dim(*auto : n)` (commence à 0 élément, `%ELEM` donne le nombre courant) ; éléments `t(i)` en lecture et en écriture, `t(*next) = x` pour ajouter à la fin d'un tableau `*auto` ; hors bornes : erreur 00121 (RNX0121), interceptable par `MONITOR`. Tableaux de structures de données : `dcl-ds d qualified dim(n)`, `likeds(x) dim(…)`, `likerec(f) dim(…)`, `extname(…) qualified dim(…)` ; `d(i).champ`, `d(i) = ds`, `ds = d(i)`, `d(*next) = ds`. `%ELEM(t)`, `%LOOKUP(valeur : t {: début {: nombre}})` (aussi sur `d(*).champ`), `SORTA[(A|D)] t` ou `SORTA d(*).champ`, `FOR-EACH item IN t … ENDFOR` (l'élément est copié dans `item`). Refusés : `dim(*var)`, `dim` sur une sous-zone, un paramètre ou un prototype, `ctdata`, `fromfile`, `perrcd`, `ascend`/`descend`/`alt`, `%LOOKUPLT/LE/GE/GT`, `%SUBARR`, `FOR-EACH(H)`, `FOR-EACH … IN %LIST/%SPLIT/%RANGE`, tableau entier en expression, élément passé par référence à un paramètre
- **`DSPLY`** : `dsply message [file-de-messages [réponse]]` — la réponse `Y` est simulée

Pour se protéger d'une boucle ou d'une récursion infinie, l'exécution s'arrête au-delà de 1 000 000 d'itérations ou de 256 appels imbriqués.

## Dates et heures

Format *ISO uniquement : date `2026-10-04`, heure `13.45.00`, timestamp `2026-10-04-13.45.00.000000`.

- Déclarations `date`, `time`, `timestamp` (aussi `date(*ISO)`, `time(*ISO)`, `timestamp(6)`) ; sans `INZ` : `0001-01-01`, `00.00.00`, `0001-01-01-00.00.00.000000`
- Littéraux `D'2026-10-04'`, `T'13.45.00'`, `Z'2026-10-04-13.45.00.000000'` ; un littéral invalide est refusé à l'analyse
- `INZ(*SYS)` : instant présent ; `INZ(*JOB)` : date du jour (il n'y a pas de travail IBM i à simuler)
- `*LOVAL` / `*HIVAL` en `INZ`, en affectation et en comparaison (ils doivent être à droite de la comparaison : `d = *loval`)
- Comparaisons entre valeurs du même type ; mélanger les types (`date = 'texte'`, `'Le ' + date`, `date + 1`, `date - date`) est refusé comme à la compilation
- Durées `%YEARS`, `%MONTHS`, `%DAYS` (date), `%HOURS`, `%MINUTES`, `%SECONDS` (heure), toutes plus `%MSECONDS` (microsecondes) pour un timestamp, à droite d'un `+` ou d'un `-` : `fin = debut + %days(30) + %months(1);`. Mois ou année vers un jour inexistant : dernier jour du mois (`D'2026-01-31' + %months(1)` = `2026-02-28`). Résultat hors de `0001-01-01` … `9999-12-31` : statut **00113** (RNX0113)
- `%DIFF(a : b : *DAYS)` : nombre entier d'unités, tronqué vers zéro (mois entiers pour `*MONTHS`) ; `%SUBDT(d : *MONTHS)` : composante. Unités `*YEARS`/`*Y`, `*MONTHS`/`*M`, `*DAYS`/`*D`, `*HOURS`/`*H`, `*MINUTES`/`*MN`, `*SECONDS`/`*S`, `*MSECONDS`/`*MS`
- Refusés tant qu'ils ne sont pas vérifiés sur IBM i : heure qui passe minuit (`T'23.00.00' + %hours(2)`), durée à gauche (`%days(1) + d`), durée non entière, `%DIFF` entre types différents ou de deux timestamps en `*SECONDS`, calcul sur `24.00.00`, `%SUBDT` à 3 ou 4 arguments
- `%DATE()`, `%TIME()`, `%TIMESTAMP()` : instant présent ; avec un argument : conversion entre types ou lecture d'un texte *ISO. Texte invalide : statut **00112** (RNX0112), interceptable par `MONITOR`
- `%CHAR(x)` et `%CHAR(x : *ISO)`, `DSPLY` d'une variable date
- Bouchons : les dates s'écrivent en texte *ISO dans `programs.json` (`"fin": "2026-11-04"`)

## Fichiers écran

`dcl-f ecran workstn;` (avec au besoin `indds(ind)`) est simulé : les écrans sont décrits dans `context/displays.json`, en majuscules, un fichier écran par entrée :

```json
{
  "CDEECRAN": {
    "indara": false,
    "keys": { "CA03": "03" },
    "formats": {
      "SAISIE": {
        "keys": { "CF05": "05" },
        "constants": [ { "row": 22, "col": 2, "text": "Code inconnu", "if": "31" } ],
        "fields": [ { "name": "CODE", "usage": "B", "type": "char(6)", "row": 5, "col": 15 } ]
      }
    }
  }
}
```

`exfmt`, `write` et `read` sur un format affichent l'écran et rendent la saisie ; une touche CA/CF déclarée positionne son indicateur. Les zones du format sont des variables du programme ; `"lc": true` sur une zone char conserve la saisie en minuscules (sinon elle est convertie en majuscules, comme un DDS sans `CHECK(LC)`). `read` ne rend que les zones I, B et H ; `usage(*update)` et `usage(*delete)` sont refusés sur un fichier écran, `write`/`exfmt` exigent `*output` et `read`/`exfmt` `*input`. Voir `fichiers_test/ecran_commande.rpgle`. L'exécution depuis VS Code d'un programme WORKSTN n'est pas encore possible (5b) : aujourd'hui seuls les tests, avec un terminal scripté, l'exécutent. Refusés : sous-fichiers, OVERLAY, DSPATR/COLOR, DS résultat, `likerec` et `extname` d'un format ou fichier écran, `chain`/`update`/`delete`/`setll` sur un format écran, extenseurs, `dcl-f` SPECIAL.

**Couleurs et attributs** : `attributes` d'une zone, d'une constante ou d'une zone système (`[{ "attributes": ["HI", "UL"], "color": "BLU", "if": "30" }]`, import DDS : `COLOR` et `DSPATR`) sont résolus selon les indicateurs et rendus par le panneau avec la palette d'un émulateur 5250 : couleurs `GRN` (défaut) `BLU` `YLW` `TRQ` `RED` `PNK` `WHT`, `RI` (vidéo inverse), `UL`, `HI` (blanc sans couleur), `BL`, `CS`, `ND`, `PC` (curseur sur la zone). La bordure d'une fenêtre prend la couleur de `WDWBORDER` ; l'écran sous une fenêtre reste à pleine intensité. Non rendus : couleur et attributs du titre de fenêtre (`WDWTITLE`), ombre des fenêtres.

Le dossier de contexte accepte aussi des sources DDS `*.dspf` (le nom du fichier donne celui du fichier écran ; `displays.json` l'emporte en cas de conflit) : voir la section « Écrans DDS » du README de `packages/rpgle-test`.

## Fichiers natifs

`dcl-f` lit et écrit les mêmes données simulées que le SQL : la table de `context/tables.json` portant le nom du fichier. Pour un fichier natif, décrivez la table avec `schema` (les zones, dans l'ordre), et au besoin `keys` et `format` :

```json
{
  "CLIENT": {
    "format": "CLIENTF",
    "keys": ["NUMCLI"],
    "unique": true,
    "schema": { "NUMCLI": "packed(7:0)", "NOM": "char(10)", "SOLDE": "DECIMAL(9,2)", "CREE": "date", "ACTIF": "ind" },
    "data": [ { "NUMCLI": 1, "NOM": "Dupont", "SOLDE": 1500.50, "CREE": "2025-01-15", "ACTIF": "1" } ]
  }
}
```

- **Fichier logique** : une entrée sans `schema` ni `data` mais avec `pfile` partage zones, lignes, verrous et SQL du fichier physique et lui donne un autre chemin d'accès (`keys` composite, `format`, `unique`, `descend` = zones clés en ordre décroissant ; à clé égale, ordre d'arrivée). Une écriture, mise à jour ou suppression par l'un est visible par l'autre. Sélection/omission (`select`/`omit`) et zones partielles ne sont pas encore simulées.

```json
{ "CLIENTDAT": { "pfile": "CLIENT", "format": "CLIENTDATF", "keys": ["CREE", "NUMCLI"], "descend": ["CREE"] } }
```

- **Déclaration** : `dcl-f client;` (ordre d'arrivée des lignes), `dcl-f client keyed;` (ordre des `keys`), `usropn` (le fichier reste fermé jusqu'à `open`) ; `disk` et `disk(*ext)` sont acceptés. Les zones deviennent des variables globales du programme (une lecture dans une procédure les met à jour même si la procédure a une variable locale de même nom ; un `dcl-s`, une zone de `dcl-ds` ou un paramètre du programme de même nom et d'un autre type est refusé comme par le compilateur, de même type il est « pas encore supporté » ; une `dcl-c` ou une `dcl-ds` de même nom est un doublon), au type de leur colonne ; `format` vaut `<FICHIER>F` par défaut et peut remplacer le nom du fichier dans `read`, `readp`, `reade`, `readpe` ; `open` et `close` exigent le nom du fichier (un nom de format est refusé avant l'exécution). Le nom du format doit différer du nom du fichier, comme pour le compilateur : un format qui porte le nom de son fichier (cas courant d'une table créée en SQL) est une erreur au `dcl-f`, `rename` est nécessaire.
- **Mots-clés de `dcl-f`** : `rename(clientf : rcli)` — le programme utilise le nouveau nom de format (`read`, `write`, `update`, `delete`, contrôles avant exécution), l'ancien n'est plus reconnu ; le premier argument doit être le format réel (sinon erreur). `prefix(c_)` ou `prefix('C_')` — chaque zone devient la variable préfixée (`NOM` → `C_NOM`) ; `prefix(c_ : 2)` remplace les 2 premiers caractères du nom (`CLNOM` → `C_NOM`) ; lectures et écritures passent par ces noms. `extfile('BIB/ARCHIVE')` ou `extfile('ARCHIVE')` — les données viennent de la table `ARCHIVE` (la bibliothèque est ignorée) ; `extdesc('BIB/CLIENT')` — la description utilisée à la compilation (zones, types, format) vient de la table `CLIENT`, les données viennent toujours de la table qui porte le nom du `dcl-f` (`dcl-f arch extdesc('CLIENT')` lit et écrit `ARCH` ; absente de `tables.json`, c'est une erreur) ; `extfile(*extdesc)` (accepté seulement avec `extdesc`, sinon erreur) prend les données dans la table d'`extdesc`. Les lignes, les verrous, les clés et l'unicité sont ceux de la table de données. Quand les deux tables diffèrent, elles doivent avoir les mêmes zones (noms et types écrits dans `tables.json`) dans le même ordre et le même nom de format (`format`, défaut `<TABLE>F`), sinon erreur au `dcl-f` nommant la différence (IBM i refuse l'ouverture : vérification de niveau CPF4131). Avec `keyed`, des `keys` (noms ou ordre) ou une valeur de `unique` différentes sont « pas encore supporté » (le programme est compilé sur les clés d'`extdesc` et exécuté sur celles des données) ; sans `keyed`, elles ne sont pas comparées. Entre apostrophes, le nom d'`extfile`/`extdesc` est sensible à la casse sur IBM i : un nom contenant des minuscules (`extfile('client')`) est refusé à l'analyse (écrivez `'CLIENT'`, les noms de `tables.json` sont en majuscules), de même qu'un nom vide ou mal formé (`'BIB/'`, `'/CLIENT'`, `'A/B/C'`). Deux `dcl-f` d'un programme ne peuvent pas avoir le même nom de format (cas courant avec `extdesc`) : `rename` est nécessaire, sinon erreur. Le nom de format de chaque `dcl-f`, renommé ou non, ne doit pas être déjà utilisé : nom d'un fichier ou d'un format, zone d'un fichier déclaré (après `prefix`), paramètre, variable, constante, structure de données ou sous-zone d'une structure non qualifiée (sinon erreur : `dcl-f client; dcl-s clientf char(1);` est refusé). Deux zones d'un fichier qui donnent la même variable après `prefix`, ou un `prefix` qui donne un nom RPG invalide (`prefix('9')` → `9NUMCLI`), sont une erreur. Toute opération qui nomme un fichier ou un format inconnu (dont l'ancien nom d'un format renommé) est refusée avant l'exécution.
- **Types de zones** : `char(n)`, `varchar(n)`, `packed`/`decimal`, `zoned`/`numeric`, `int`, `uns`, `smallint`, `bigint`, `ind`, `date`, `time`, `timestamp` ; les dates et heures s'écrivent en texte *ISO dans `data`, les indicateurs `"1"`/`"0"`.
- **Opérations** : `read`, `readp`, `reade`, `readpe`, `chain`, `setll`, `setgt` (clé simple ou liste `(a : b)`, clé partielle acceptée, `*start`/`*loval`/`*end`/`*hival`), `open`, `close`. `chain` sur un fichier sans clé lit par numéro d'enregistrement (valeur numérique entière). Après une lecture (`read`, `readp`, `reade`, `readpe`, `chain` trouvé), le fichier est positionné sur l'enregistrement lu : `read` lit le suivant, `readp` le précédent. `reade fichier;` / `readpe fichier;` sans clé comparent avec la clé complète du dernier enregistrement lu.
- **Extenseurs** : `(N)` sur `read`, `readp`, `reade`, `readpe`, `chain` — lecture sans verrou, sans enregistrement courant (un `update`/`delete` sans relecture donne 01221). `(E)` sur toute opération de fichier (`read`…, `chain`, `setll`, `setgt`, `write`, `update`, `delete`, `unlock`, `open`, `close`), combinable avec `N` (`(EN)`, `(NE)`) : une erreur de fichier (01211, 01215, 01221, 01021…) ne lève pas d'exception, `%ERROR` vaut `*ON` et `%STATUS` le statut, une ligne `[JOBLOG]` est écrite et le programme continue (même dans un `MONITOR`, qui n'est pas déclenché) ; `%STATUS` est remis à 0 au début de toute opération avec `(E)` ; une opération avec `(E)` qui réussit remet `%ERROR` à `*OFF`, une opération sans `(E)` ne le change pas. `%ERROR` vaut `*OFF` au départ et est commun au programme et à ses procédures. Les refus « pas encore supporté » et les erreurs de données traversent `(E)`, ainsi que les erreurs levées pendant l'évaluation des opérandes (clé, numéro d'enregistrement), même une erreur de fichier dans une procédure appelée dans la clé : `(E)` n'intercepte que les erreurs de l'opération elle-même. `dsply(e)` remet aussi `%ERROR` à `*OFF` et `%STATUS` à 0.
- **Fonctions** : `%eof`, `%found`, `%equal`, `%open`, avec un nom de fichier (un nom de format est refusé, comme par le compilateur), ou sans argument (dernière opération qui a positionné cet indicateur). `setll`, `setgt` et `chain` trouvé remettent `%eof(fichier)` à `*OFF` (`%eof` sans argument est inchangé) ; après un `chain` non trouvé, lire `%eof(fichier)` avant une nouvelle lecture est « pas encore supporté ».
- **USAGE** : `usage(*input)` (défaut), `usage(*output)`, `usage(*update)` (avec lecture), `usage(*delete)` (avec mise à jour et lecture), combinables avec `:` (un même mot répété est une erreur). Une opération non permise par l'`USAGE` est une erreur de l'interpréteur (`WRITE` sans `*OUTPUT`, `UPDATE` sans `*UPDATE`, `DELETE` sans `*DELETE`), signalée avant l'exécution du programme, même dans une branche ou une procédure jamais exécutée (comme le nom de fichier au lieu du format pour `write`/`update`, ou un fichier inconnu). Un fichier en `*UPDATE` ou `*DELETE` verrouille chaque enregistrement lu.
- **Écriture** : `write`, `update` prennent le nom du **format** (`write clientf;`, pas `write client;`) et utilisent les zones du fichier, variables globales du programme (dans une procédure, une variable locale de même nom ne les masque pas) ; `delete` accepte le nom du fichier ou du format : `delete clientf;` supprime l'enregistrement courant, `delete cle clientf;` supprime par clé complète (`%FOUND` indique si elle existait ; trouvée, il n'y a plus d'enregistrement courant et la position est perdue : relire ou repositionner avant `read`, `update` ou `delete`). `unlock fichier;` (fichier en `*UPDATE`) libère l'enregistrement courant. `write` ajoute en fin de table sans changer la position de lecture ; `update` réécrit l'enregistrement lu en dernier (un `chain` ou un `read` réussi) ; ils sont vus aussitôt par le SQL et par les autres ouvertures du fichier. Une zone `char` est écrite sans ses blancs de fin, une zone `varchar` telle quelle.
- **Clé unique** : avec `"unique": true` dans la table, un `write` ou un `update` qui crée une clé déjà présente échoue en statut **01021** (RNX1021), interceptable par `MONITOR`/`ON-ERROR 01021` ; en SQL, `INSERT` ou `UPDATE` donne `SQLCOD` -803. Des données de `tables.json` qui contiennent déjà une clé en double sont une erreur au `dcl-f`. `update` ou `delete` sans enregistrement lu (ou déjà mis à jour ou supprimé) : statut **01221** (RNX1221). Une zone clé modifiée avant `update` est acceptée ; la lecture séquentielle suivante, dont la position IBM i n'est pas vérifiée, est refusée.
- **Verrous** : l'enregistrement lu par un fichier en mise à jour est verrouillé jusqu'à l'`update`, le `delete`, l'`unlock`, une autre lecture, un `setll`/`setgt`, la fermeture du fichier ou la fin du programme. Lire un enregistrement tenu par une autre ouverture (par exemple dans un programme appelé), ou le modifier ou le supprimer en SQL, est « pas encore supporté » (l'attente de verrou n'est pas simulée). Une lecture avec `(N)` d'un enregistrement verrouillé par une autre ouverture réussit, comme sur IBM i : elle lit sans demander de verrou.
- **Ordre des clés caractère** : l'ordre EBCDIC d'IBM i (minuscules avant majuscules avant chiffres). Un caractère hors du jeu invariant dans une clé est refusé.
- **Données** : une zone absente ou `null` dans une ligne de `tables.json`, ou une valeur qui ne tient pas dans sa zone (texte trop long, trop de chiffres ou de décimales) est une erreur. Un `INSERT` SQL qui omet des colonnes d'une table décrite par `schema` leur donne la valeur par défaut IBM i (blanc, zéro, `'0'`, `0001-01-01`, `00.00.00`, `0001-01-01-00.00.00.000000`).
- **Statuts** : opération sur un fichier `usropn` non ouvert : 01211 (RNX1211) ; `open` d'un fichier déjà ouvert : 01215 (RNX1215). `open` remet `%EOF`, `%FOUND` et `%EQUAL` du fichier à `*OFF` et repositionne au début. Ils sont interceptables par `MONITOR`/`ON-ERROR 01211` ou `*FILE`, ou par l'extenseur `(E)` de l'opération (`%ERROR`, `%STATUS`).
- **Données partagées avec le SQL** : un `INSERT`, `UPDATE` ou `DELETE` est vu par les lectures suivantes. Un programme appelé a sa propre position dans le fichier.
- **Structures de données et fichiers** : `dcl-ds x likeds(y);` (sous-zones de `y`, `INZ` non repris sauf `INZ(*LIKEDS)`), `likerec(format {: *ALL|*INPUT|*OUTPUT|*KEY})` (zones d'un format de `dcl-f`), `extname('FICHIER' {: 'FORMAT'} {: type})` (zones de la table de `tables.json`) ; affectation de DS entière entre DS de même disposition ; paramètres `likeds`/`likerec` (référence, `const`, `value`) avec contrôle de filiation ; lecture dans une DS (`read f ds;`, `chain k f ds;`, `readp`, `reade`, `readpe` : les zones du programme ne changent pas), `write fmt ds;` et `update fmt ds;` depuis une DS ; `%KDS(ds {: n})` comme clé ; `%FIELDS(z1 : z2)` dans `update`. Non supporté : `likeds` d'une DS tableau, retour `likeds`, `*NULL`/`EXT`/`prefix` sur `extname`, `const`/`value` sans filiation.
- **INFDS** : `dcl-f client keyed infds(info);` puis une DS `info` (principal, non qualifiée, déclarée après le `dcl-f`) dont les sous-champs portent un mot-clé à la place du type : `*file` (nom, 8 car.), `*status` (zoné 5,0 : 00000, 00011 fin de fichier, 00012 introuvable, ou le statut d'erreur 01xxx, même interceptée par `(E)`), `*opcode` (opération sur 5 car. + `F` fichier / `R` format), `*routine` (nom de la procédure en cours ; `*DETC` dans le principal et ses sous-routines, `*INIT` dans `*INZSR` : comportement non vérifié sur IBM i), `*record` (format). Champs `ind` en `pos(9)` (ouvert) et `pos(10)` (fin de fichier). Mise à jour après chaque opération. `%STATUS(fichier)` rend le statut de la dernière opération sur ce fichier (avec ou sans INFDS) ; sur un fichier écran aussi. Refusés : autres positions et mots-clés (`*size`, `*proc`...), INFDS partagé entre deux fichiers. **Fichier écran** : mêmes sous-champs, plus `char(1) pos(369)` : octet AID de la dernière lecture (ENTER x'F1', F1-F12 x'31'-x'3C', F13-F24 x'B1'-x'BC', PageUp x'F4', PageDown x'F5') ; `*status` 00013 au WRITE sur sous-fichier plein, 00011 en fin de READC, 00012 au CHAIN absent ; le curseur (370-371) et les rangs de sous-fichier (378-381) sont refusés.
- **DCL-F local** (dans une `dcl-proc`) : ouvert à chaque appel, fermé au retour (position perdue, `usropn` fermé s'il est resté ouvert) ; ses zones ne sont pas des variables : tout `read`, `chain`, `write`, `update` exige une DS résultat (`dcl-ds x likerec(format);`). INFDS locale permise (DS déclarée dans la même procédure). Règles d'après un texte non sourcé, non vérifiées sur IBM i. Refusés : `static`, WORKSTN local, appel récursif de la procédure.
- **Refusé** (« pas encore supporté ») : mots-clés de `dcl-f` autres que ceux décrits plus haut, `extfile(variable)`, `prefix(x : n)` avec `n` plus long qu'un nom de zone, `prefix('DS.')` (zones dans une structure qualifiée), `reade`/`readpe` sans clé avant toute lecture réussie, après `open`/`setll`/`setgt`/`delete`, après un `chain` non trouvé ou une lecture en échec (fin de fichier, `reade`/`readpe` sans correspondance), ou sur un fichier sans clé, extenseurs d'opération autres que `(E)` et `(N)` (`(N)` hors lectures), `callp(e)`, `delete` par clé partielle, `update` ou `delete` sans nouvelle lecture après `setll`/`setgt`, un `delete` par clé, un `write` (effet sur le verrou de l'enregistrement courant non vérifié) ou un `update` en échec 01021, `unlock` d'un fichier sans `*UPDATE`, `update` ou `delete` d'un enregistrement supprimé entre-temps, lecture séquentielle après un `CHAIN` non trouvé, après une fin de fichier, après un `READE`/`READPE` sans correspondance ou après un `delete` par clé, `CHAIN` par numéro d'enregistrement après une suppression (y compris par un programme appelant) ou avec un rang non entier, `setll`/`setgt`/`reade`/`readpe` par valeur sur un fichier sans clé, valeur de clé qui ne tient pas dans la zone clé, `close` d'un fichier déjà fermé, `disk(…)` autre que `*ext`, fichiers impression.

**Membres (`EXTMBR`)** : remplacez `data` par `"members": { "MBR1": [lignes], "MBR2": [lignes] }` (mêmes zones, clés et verrous ; `members` exclut `data`). Sans `EXTMBR` ou avec `EXTMBR('*FIRST')`, le fichier lit le premier membre, qui est aussi la table vue par le SQL. `EXTMBR('MBR2')` lit et écrit ce membre ; un membre inconnu est une erreur, et `LIKEFILE` hérite d'`EXTMBR` du modèle (surchargeable). `EXTMBR(variable)` exige `USROPN` : la variable (`char`/`varchar`, casse conservée, blancs de fin ignorés) est lue à chaque `OPEN`, jamais après ; un membre inconnu donne le statut 01217 (`OPEN(E)`), un nom vide est une erreur ; `*FIRST` et `*ALL` sont permis dans la variable. `EXTMBR('*ALL')` : `READ` et `READP` traversent les membres dans l'ordre de création (membres vides sautés, `%EOF` une seule fois à la fin), `UPDATE` permis ; `KEYED`, `CHAIN`, `SETLL`, `SETGT`, `READE`, `READPE`, `WRITE` et `DELETE` refusés. Le nom du membre lu se récupère dans l'INFDS en `POS(129)` (`CHAR(10)`).

**DS texte** : une structure de données scalaire dont toutes les sous-zones sont `char` est un tampon d'octets (un caractère = un octet), initialisé à blancs puis aux `INZ` des sous-zones (les trous restent en blancs). `ds = chaîne`, `chaîne = ds`, `ds1 = ds2` copient des octets (blancs à droite si la source est plus courte, troncature à droite sinon, dispositions quelconques entre DS texte) ; une DS texte se lit comme un `char` de sa longueur (`dsply`, concaténation, comparaison avec complétion de blancs, `%len`, `%size`, `%subst`, `%trim`, `%triml`, `%trimr`) et `%subst(ds : p : n) = valeur` écrit dans le tampon et les sous-zones. Un paramètre `char(n) const` reçoit le texte ; un `char(n)` par référence reçoit une erreur. Dans une DS texte, des sous-zones peuvent se recouvrir sur les mêmes octets : `POS` qui se chevauchent, `OVERLAY(cible)`, `OVERLAY(cible : pos)` (base 1) et `OVERLAY(cible : *NEXT)` (curseur par cible : juste après la dernière sous-zone qui l'a recouverte, 1 pour la première) ; la cible est une sous-zone déclarée avant dans la même DS, ou la DS elle-même (équivalent de `POS`). Les `INZ` explicites s'écrivent dans l'ordre de déclaration (le dernier gagne), une sous-zone sans `INZ` n'écrase rien. Refusés : débordement de la cible, cible inconnue, `POS` avec `OVERLAY`, un champ sans `POS` ni `OVERLAY` après un `OVERLAY` (position ambiguë), tout recouvrement dès qu'une sous-zone n'est pas `char`. Refus conservés : DS avec une sous-zone non `char` (packed, int, date, varchar…), DS tableau (`DIM`), DS sans sous-zone, valeur numérique dans une DS. Règles issues de documents non vérifiés sur IBM i.

**Fichier décrit par programme (`DISK(n)`)** : un fichier plat s'écrit `"FICPLAT": { "recordLength": 40, "rows": ["CLI001Dupont ...", ...] }` (chaque ligne = `recordLength` caractères ; `"unique": true` pour refuser les clés en double). `dcl-f ficplat disk(40) usage(*update:*output) keyed(*char:6) keyloc(1);` puis `chain 'CLI001' ficplat enreg;`, `read`, `readp`, `reade`, `readpe`, `setll`, `setgt`, `write`, `update`, `delete` avec une structure de données (nom du fichier, pas de format ; pas de `%KDS` ni `%FIELDS`). Les sous-zones de la DS sont lues et écrites à leur `pos` : `char`, `packed`, `zoned`, `int`, `uns` (un caractère = un octet ; zoned négatif : dernier chiffre `J`-`R`/`}`). DS plus courte que l'enregistrement : fin ignorée en lecture, blancs en écriture ; plus longue : blancs en lecture, tronquée en écriture ; sous-zones qui se chevauchent refusées à l'écriture. Clé = octets (clé partielle permise, plus longue que `KEYED(*CHAR:k)` refusée) ; une variable `packed` ou `int` en argument est encodée en octets. Sous-zones `date`, `time`, `timestamp` (texte *ISO de 10, 8 et 26 caractères). `extfile('T')` ou `extfile('BIB/T')` permis avec `DISK(n)` (nom de table). Une table typée de `tables.json` (avec `schema`) se lit aussi à plat : `DISK(n)` doit valoir la somme des tailles des colonnes (types `char`, `packed`, `zoned`, `int`, `uns`) et les lignes restent partagées avec le SQL et les fichiers natifs ordinaires ; `WRITE` et `UPDATE` décodent les octets vers les colonnes. Sous-zone `varchar(n)` : préfixe de longueur de 2 octets (grand-boutiste) puis `n` octets, blancs après les caractères utiles à l'écriture ; une longueur lue supérieure à `n` donne l'erreur 00115 (RNX0115). `LEN(n)` de `DCL-DS` (1 à 16773104) fixe la longueur de la DS : il doit couvrir la dernière sous-zone (RNF3434), une DS sans sous-zone (tampon brut) et `LEN` avec `LIKEDS`/`LIKEREC`/`EXTNAME` sont refusés. Refusés : `float` dans la DS, `varchar` à préfixe de 4 octets, `date`/`time`/`varchar` en colonne d'une table lue à plat (tampon DB2 non simulé).

## Limites connues

- Fichiers écran : mode scripté seulement (le mode interactif viendra), impressions non supportées ; fichiers natifs : pas d'`extfile` par variable ; la bibliothèque d'`extfile`/`extdesc` est ignorée ; `(E)` seulement sur les opérations de fichier et `dsply`
- Pas de `float` ; tableaux : voir la liste des refus dans « Tableaux »
- Pas de `LIKE`, de `/COPY`, ni de paramètres pour le programme principal
- `ctl-opt` est accepté mais ses options sont ignorées, sauf `DATFMT`/`TIMFMT` (seul `*ISO` est accepté)
- Un programme appelé repart toujours de zéro, comme s'il s'était terminé avec `*INLR = *ON` : ses variables ne sont pas conservées d'un appel à l'autre
- Seul le dossier du programme exécuté est cherché pour les sources appelés
- SQL : pas de curseurs, de jointures, de `ORDER BY` ni de `LIKE`
- `%char` ne connaît les décimales que d'une variable passée directement : `%char(total + 1)` affiche `16`, pas `16.00`
- Calculs en virgule flottante JavaScript (environ 15 chiffres significatifs)
- Dates : pas encore de formats autres que *ISO, de conversion numérique ↔ date, ni de dates en SQL

## Développement

```bash
npm install
npm test          # compile puis lance les tests (node:test)
npm run watch     # recompile à chaque modification
npm run package   # crée le paquet .vsix installable (Extensions → … → Installer depuis un VSIX)
```

Dans VS Code, **F5** lance une fenêtre de développement avec l'extension chargée, ouverte sur ce dépôt : les exemples de `fichiers_test/` et le contexte `context/` y sont directement utilisables.

| Dossier | Contenu |
|---|---|
| `src/` | Lexer, parser, interpréteur, runtime, moteur SQL, types RPG |
| `test/` | Tests unitaires et de non-régression |
| `fichiers_test/`, `test.rpgle` | Programmes d'exemple |
| `context/` | Données SQL et bouchons de programmes pour les exemples |

Les tests sont lancés par GitHub Actions à chaque push sur `main` et à chaque pull request.
