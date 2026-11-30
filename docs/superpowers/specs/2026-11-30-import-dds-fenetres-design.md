# Import DDS et fenêtres 5250 (en test) — conception

Prolonge `2026-10-10-ecrans-design.md` (5a : modèle d'écran, simulateur, terminal scripté) et
`2026-11-28-sous-fichiers-design.md`. Le rendu des fenêtres dans le panneau 5250 est un **incrément suivant** (non traité ici).

## Intention

Faire tourner **tel quel** un vrai DSPF (écran de recherche avec sous-fichier, fenêtre de confirmation, fenêtre de
sélection avec sous-fichier) sous l'interpréteur, d'abord en **test** (terminal scripté, `rpgle-test`), sans réécrire
`displays.json` à la main. Cas réel de l'utilisateur : un écran de critères, une liste avec sous-fichier, une fenêtre de confirmation, une fenêtre de sélection avec sous-fichier, un format ASSUME ; le programme passe par les fenêtres.

Le fichier réel est confidentiel : il reste dans `local/dds/` (ignoré par git). Tests et documentation utilisent des DDS
composés pour l'occasion qui reproduisent les mêmes constructions.

## Objectifs

- **Morceau 1 — fenêtres dans le modèle et le simulateur** (testables avec `displays.json`, sans DDS) :
  `window` sur un format ; coordonnées des zones relatives à la fenêtre ; sous-fichier dans une fenêtre ; format `BLANKFMT`/`ASSUME` ;
  écran du dessous conservé (pile) ; scénario scripté inchangé (une saisie par EXFMT).
- **Morceau 2 — import DDS** : lecture du source en colonnes → `DisplayFileDefinition` identique à celle de `displays.json`
  (mêmes validations, un seul chemin d'exécution). Sources acceptées par le contexte : `*.dspf` à côté de `displays.json`.
- Mots-clés couverts (cible = DSPF réel) : `DSPSIZ(24 80 …)`, `INDARA`, `CAnn`/`CFnn` (+ texte ignoré), `OVERLAY`, constantes
  (y compris sur **deux lignes**, continuation `-`), zones `I/O/B/H` (positions, longueur, type, décimales), conditionnement
  par indicateurs (`nn`, `Nnn`), `REF(*LIBL/F)` + `REFFLD(ZONE)`, `VALUES(...)`, `DATE`/`TIME` + `EDTCDE(Y)`,
  `SFL`, `SFLCTL`, `SFLSIZ`, `SFLPAG`, `SFLDSP`, `SFLDSPCTL`, `SFLCLR`, `SFLEND(*MORE|*SCRBAR)`, `SFLCSRRRN(&zone)` (+ zone cachée),
  `WINDOW(l c h w [*NOMSGLIN])`, `WDWBORDER`, `WDWTITLE`, `USRRSTDSP`, `ASSUME`.
- Attributs d'affichage `DSPATR`/`COLOR` (même conditionnés par indicateur, ligne de continuation) : lus et **conservés** dans le
  modèle (le panneau les affichera plus tard), **sans effet en test**. Une ligne `nn DSPATR(...)` conditionne l'attribut, jamais la zone.
- Tout mot-clé DDS non listé : **refus explicite** à l'import (message français : mot-clé, format, numéro de ligne). `PRINT`, `*DS3` : acceptés, sans effet.

## Non-objectifs

- Rendu des fenêtres dans le panneau (incrément suivant) ; fenêtres déplaçables, `WDWBORDER` graphique ; messages `ERRMSG`/`MSGCON`.
- Fichiers PF/LF en DDS (seulement l'écran) ; `COMP/CMP/RANGE` (validation par DDS autre que `VALUES`) ; `CHECK` autres que `LC` ;
  couleurs/attributs *effectifs* ; mode insertion ; positionnement du curseur autre que `SFLCSRRRN`.

## Anti-objectifs

- Un second modèle d'écran ou un second chemin d'exécution pour le DDS importé.
- Approximer en silence (traiter une fenêtre comme un écran plein) : un mot-clé non géré est refusé, pas ignoré (sauf les cosmétiques listés).
- Embarquer du contenu du DSPF confidentiel dans le dépôt (tests, docs, messages d'erreur d'exemple).

## Approches

- **A (retenue)** : la fenêtre est une propriété du format ; la composition reste par lignes ; `Screen` gagne `window`
  (position, taille, titre, bordure) et la pile `underlying` (formats affichés dessous, intacts) pour le panneau futur.
  Peu de risque pour `overlay` et les sous-fichiers ; en test on observe : quel format, où, quelles zones saisissables.
- **B (écartée)** : pile de calques à rectangles avec gestion des zones masquées : fidélité graphique sans bénéfice en test, refonte d'une composition qui marche.

## Décisions de l'utilisateur

Fenêtres incluses (le programme réel y passe) ; d'abord en test, panneau ensuite ; approche A ; import DDS = même modèle que `displays.json`.

## Choix du rédacteur (à corriger si besoin)

- **Types `REFFLD`** : résolus dans la table du contexte (`tables.json`) portant le nom de `REF` (ou de `REFFLD(zone fichier)`),
  colonne de même nom que la zone ; absente → erreur d'import nommant zone, format, ligne. Longueurs/décimales viennent de la colonne.
- **Zones saisie** `A` char / `S` zoned : types lus du DDS (longueur + `A`/`S`/`P`, décimales) ; `P` packed accepté, `B` binaire refusé.
- **`VALUES(...)`** : une saisie hors liste est refusée par l'écran avec un message sur la ligne 24 (même mécanisme que les contrôles de saisie
  existants : l'écran est réaffiché, le programme ne reprend pas) ; message à vérifier IBM i (texte exact CPF5xxx non modélisé).
- **`DATE`/`TIME`** : zones sortie seule sans nom de zone RPG, alimentées par l'horloge de l'interpréteur (`clock`) ; sans `EDTCDE` la date est JJMMAA (6 chiffres), avec `EDTCDE(Y)` JJ/MM/AA (séparateurs insérés dans les mêmes chiffres) ; format de date du job supposé *DMY, à vérifier IBM i.
- **`SFLCSRRRN(&Z)`** : `Z` reçoit le rang du sous-fichier désigné par le scénario (la dernière ligne ciblée par `lines`), sinon 0 ; à vérifier IBM i.
- **`SFLEND(*SCRBAR)`** : pas de texte de fin (barre de défilement) ; `*MORE` comme aujourd'hui.
- **Fenêtre** : `WINDOW(l c h w)` donne la zone intérieure ; la bordure et le titre sont **à l'extérieur** et n'ajoutent pas de lignes
  de zones ; coordonnées de zones relatives à la fenêtre ; **à vérifier IBM i** (bordure incluse ou non dans `h`/`w`, lignes minimales).
- **`USRRSTDSP` et `ASSUME`/`BLANKFMT`** : conservés dans le modèle ; en test, un format `ASSUME` (ex. `BLANKFMT`) écrit n'altère pas
  les formats dessous (il ne vide pas la fenêtre) ; semantique de restauration de l'écran à la fermeture d'une fenêtre : **à vérifier IBM i** (hypothèse retenue :
  fermer une fenêtre restaure l'écran dessous ; sans `USRRSTDSP` la restauration est automatique).
- **Dossier de contexte** : `loadContextFromFolder` découvre `*.dspf` (nom du fichier écran = nom de fichier sans extension, comme `displays.json`) ; en cas de
  conflit avec `displays.json`, `displays.json` gagne, avec un message d'avertissement dans la sortie.
- **Test du fichier réel** : un script `npm run rpg`/test local, ignoré si `local/dds/` est vide, prouve que le DSPF s'importe ; jamais exécuté en CI.
- **Cosmétiques et surcharges refusées** : la couleur et l'attribut de `WDWTITLE` sont ignorés (cosmétiques). Une zone `R` avec longueur ou
  décimales explicites (surcharge de la référence) est refusée dans cet incrément (écart IBM i, à traiter plus tard).

## Choix du rédacteur (suite : questions du relecteur)

- **Format colonnes** : l'analyseur suit strictement la disposition DDS standard (colonne 6 = `A`, 7-8 commentaire `*` en col. 7, 7-9/8-9 conditionnement
  `[N]nn`, 17 = `R`/`K`/vide, 19-28 nom, 29 référence `R`, 30-34 longueur, 35 type, 36-37 décimales, 38 usage, 39-41 ligne, 42-44 colonne,
  45+ mots-clés) ; continuation `-` (littéral qui se poursuit en colonne 45 de la ligne suivante) et `+` (mot-clé qui se poursuit). Les DDS de
  test sont **composés par le constructeur** d'après les constructions de la liste ci-dessus ; le fichier réel de l'utilisateur (`local/dds/`)
  sert de recette locale (« il s'importe ») sans jamais entrer dans le dépôt.
- **EXFMT d'une fenêtre** : seules les zones de la fenêtre sont lisibles et modifiables ; les formats dessous restent affichés (`underlying`)
  mais non saisissables. Une saisie du scénario sur une zone d'un format dessous est une erreur de scénario (message précis).
- **Fermeture d'une fenêtre** : règle de départ (à vérifier IBM i) : un format fenêtre s'empile sur l'écran courant ; l'écriture d'un format
  **non fenêtre** sans `OVERLAY` efface écran et fenêtres (comportement actuel) ; avec `OVERLAY` elle s'ajoute et les fenêtres sont fermées ; un
  format `ASSUME` (`BLANKFMT`) ne modifie rien. Il n'y a pas de fermeture explicite.
- **Refus de `VALUES`** : même convention que les contrôles de saisie existants (`ScriptedTerminal` : un écran réaffiché avec message d'erreur
  fait échouer le scénario avec « saisie refusée par l'écran : … ») ; un test d'erreur de saisie scripte donc la saisie valide, pas une relance.
- **`REF`/`REFFLD`** : nom de fichier comparé sans casse et sans bibliothèque (`*LIBL/F` → `F`) ; `tables.json` est chargé avant les `.dspf` ;
  `REF` vers un fichier sans table → erreur d'import nommant fichier, zone, format, ligne.
- **`DSPATR`/`COLOR`** : `displays.json` accepte aussi un champ optionnel `attributes` (mêmes valeurs, même conditionnement par indicateur) validé
  légèrement ; le modèle est ainsi unique, sans attribut propre à l'import.

## Laissé au constructeur

Forme exacte des types (`Screen.window`, `underlying`) ; découpage de l'analyseur DDS (colonnes, continuation, indicateurs) ;
traitement des lignes de continuation `+` des mots-clés ; messages d'erreur ; ordre d'implémentation à l'intérieur de chaque morceau ;
format des attributs conservés (`DSPATR`/`COLOR`) dans le modèle.

## Points à vérifier sur IBM i

Hypothèses retenues faute de pouvoir les vérifier sans machine IBM i ; chacune est une décision provisoire, jamais présentée comme acquise :

- Bordure de fenêtre : à l'extérieur ou à l'intérieur de la taille `WINDOW(l c h w)`, et origine = coin de la bordure ou de la zone intérieure ? (retenu : taille = zone intérieure, bordure à l'extérieur ; coordonnées de fenêtre provisoires).
- Sémantique de fermeture d'une fenêtre (pile, restauration de l'écran dessous, absence de fermeture explicite).
- `USRRSTDSP` : restauration par le programme ou automatique ; conservé dans le modèle sans effet propre.
- `*NOMSGLIN` et dernière ligne de la fenêtre (ligne de message réservée ou non).
- `SFLCSRRRN` : rang rendu (reste 0 sur une touche CA, lignes ciblées par le scénario sinon).
- `VALUES` : texte et mode exact du refus (message CPF5xxx non modélisé).
- Usage blanc (colonne 38) lu comme `O` pour une zone d'écran.
- Règles de continuation `-` (littéral) et `+` (mot-clé), et zone des mots-clés lue jusqu'à la fin de ligne.
- `DATE` : ordre des chiffres selon le format de date du job (retenu *DMY : JJMMAA ; `EDTCDE(Y)` : JJ/MM/AA).
- `DSPATR(PR)` et `DSPATR(MDT)` : refusés (changent le comportement : protection de la zone, MDT et READC) ; valeurs inconnues refusées.
