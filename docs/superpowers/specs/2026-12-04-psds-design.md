# *PSDS (Program Status Data Structure) — incrément 1

Source de la cartographie : document « PSDS complète et injection du contexte » fourni par l'utilisateur (généré, donc **à vérifier IBM i**, pas une source indépendante). Décision utilisateur : valeurs d'environnement injectables, avec des valeurs par défaut réalistes (jamais vides ni à zéro sur IBM i).

## Déclaration

`dcl-ds nom psds [qualified];` … `end-ds;` — une seule par programme, dans le programme principal (hors procédure) : sinon erreur explicite.
Une sous-zone est soit un mot-clé spécial à la place du type, soit un type + `POS(n)` :

| Mot-clé | Position | Type | Valeur |
|---|---|---|---|
| `*PROC` | 1–10 | char(10) | nom du programme (fichier source en majuscules, sans extension, 10 car.) |
| `*STATUS` | 11–15 | zoned(5,0) | statut courant = `%STATUS` du programme (0 au départ) |
| `*ROUTINE` | 29–36 | char(8) | `*DETC` au cycle principal (nom de la procédure en cours dans une procédure, 8 car.) |
| `*PARMS` | 37–39 | zoned(3,0) | nombre de paramètres reçus (`%PARMS`) |

Sous-zones par `POS(n)` (type imposé, sinon refus) :

| POS | Type | Valeur / source |
|---|---|---|
| 16 | zoned(5,0) | statut précédent (0 au départ ; devient l'ancien statut quand le statut change) |
| 81 | char(10) | `programLibrary` (défaut `QGPL`) |
| 244 | char(10) | `jobName` (défaut `QDFTJOBD`) |
| 254 | char(10) | `jobUser` (défaut `QUSER`) |
| 264 | zoned(6,0) | `jobNumber` (défaut 100001) |
| 276 | zoned(6,0) | date système au démarrage, format du job *DMY (JJMMAA), comme la zone `DATE` (horloge du test) |
| 282 | zoned(6,0) | heure système au démarrage HHMMSS |
| 304 | char(10) | `sourceFile` (défaut `QRPGLESRC`) |
| 314 | char(10) | `sourceLibrary` (défaut = `programLibrary`) |
| 324 | char(10) | `sourceMember` (défaut = nom du programme) |
| 334 | char(10) | `programName` (défaut = nom du programme) |
| 344 | char(10) | nom du module (= nom du programme) |
| 358 | char(10) | `currentUser` (défaut = `jobUser`) |

Toute autre position, ou un type différent à une position supportée, est **refusée** (`unsupported`, message français) ; notamment 21–28, 40–80, 91–190, 191–275, 288–303, 354–357, 368–429 (valeurs dynamiques d'exception ou format de date incertain : incrément ultérieur). Les chevauchements restent régis par les règles existantes des DS.

## Fourniture du contexte (priorité décroissante)

1. `InterpreterOptions.jobContext` : `{ jobName, jobUser, currentUser, jobNumber, programLibrary, programName, sourceFile, sourceLibrary, sourceMember }` (tous facultatifs ; l'horloge est `clock` existant). Le paquet de test l'expose en option `jobContext` de `rpg.load`.
2. Variables d'environnement `IBMI_JOB_NAME`, `IBMI_JOB_USER`, `IBMI_JOB_NUMBER`, `IBMI_PGM_LIB`.
3. Défauts du tableau ci-dessus. Valeurs tronquées à la longueur de la zone, en majuscules, cadrées à gauche (char).

## Exécution

- Les valeurs sont posées à la déclaration de la DS (`initProgram`), puis `*STATUS` / pos. 16 sont rafraîchis chaque fois que `runtime.status` change (voir `control-flow.ts` autour de la ligne 121) ; `*PARMS` vaut le nombre d'arguments reçus.
- Une PSDS non qualifiée expose ses sous-zones comme variables ; qualifiée : `nom.zone`. Les sous-zones sont lisibles ; les écrire est permis (comme sur IBM i) mais écrasé au prochain rafraîchissement.
- Le tampon n'est pas un tampon d'octets de 429 : seules les sous-zones déclarées existent (DS non « texte »).

## Hors périmètre (refusés)

Zones d'exception (21–28, 40–80, 91–190), dates de compilation, `*STATUS` mis à jour par erreur de fichier (seulement par MONITOR existant), PSDS dans une procédure, deux PSDS.

## À vérifier IBM i

Cartographie complète du document ; `*ROUTINE` = `*DETC` ; statut précédent ; format de la date en 276 selon le job ; valeur de `*PROC` en ILE (module vs programme).

## Tests (fichier `test/psds.test.js`)

Déclaration simple, `*PROC` du nom de fichier, valeurs par défaut, `jobContext`, variables d'environnement, `POS` refusé (position inconnue, mauvais type), deux PSDS refusées, PSDS en procédure refusée, `*PARMS` avec un appel de programme paramétré, `*STATUS` après un MONITOR qui attrape une erreur, qualifiée, paquet de test (`jobContext`).
