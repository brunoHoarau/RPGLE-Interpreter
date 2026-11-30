# Import DDS et fenêtres 5250 (en test) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** faire tourner en test (terminal scripté) un DSPF réel avec sous-fichier et fenêtres, sans écrire `displays.json` à la main.

**Architecture:** partie 1 (tâches 1-4) : le modèle `displays.json` et le simulateur gagnent les fenêtres (pile d'écrans dessous), les attributs cosmétiques, `VALUES`, `DATE`/`TIME`, `SFLCSRRRN`, `*SCRBAR`. Partie 2 (tâches 5-8) : un analyseur DDS en colonnes produit un objet **au format `displays.json`**, validé par le même `normalizeDisplays` (un seul chemin d'exécution) ; le chargeur de contexte découvre les `*.dspf`.

**Tech Stack:** TypeScript (moteur, `node:test`), JS (rpgle-test, Vitest).

**Spec:** `docs/superpowers/specs/2026-11-30-import-dds-fenetres-design.md` (+ `2026-10-10-ecrans-design.md`, `2026-11-28-sous-fichiers-design.md`).

## Global Constraints

- Tout ce qui n'est pas supporté est refusé explicitement, jamais approximé ; messages en français ; erreurs d'import citant mot-clé, format et **numéro de ligne**.
- Un seul modèle d'écran et un seul chemin d'exécution : l'import DDS produit un objet `displays.json` passé à `normalizeDisplays`.
- **Confidentialité** : `local/dds/` est ignoré par git ; aucun nom de format, de zone, de fichier ni de texte du DSPF réel ne doit apparaître dans un fichier committé (tests, docs, messages). Les DDS de test sont inventés (noms `LISTCLI`, `POPUP`, `SELCLI`…) mais reproduisent les mêmes constructions.
- Aucun fichier de `src/` ni de `test/*.test.js` > 400 lignes (viser ≤ 380 en test) ; `definition.ts` (190 l.) et `simulator.ts` (246 l.) grossissent : créer de nouveaux fichiers plutôt que dépasser (`definition-window.ts`, `window.ts`, `src/dds/`).
- Fonctions libres, état en premier paramètre (moteur). Tests `node:test` dans `test/<domaine>.test.js` avec `require('./helpers')`.
- Les 1031 tests du moteur et 82 du paquet restent verts après chaque tâche (`npm run --silent check`).
- TDD : constater le ROUGE ; tests d'échec avec fragment de message précis, jamais « n'importe quelle erreur ».
- Commits en français, terminés par `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>` ; branche `feat/import-dds` ; pas de fusion sans demande ; ne jamais committer `skills/`, `local/`, `.vscode/launch.json`, `scripts/demo-sous-fichier.js`.

## Review Focus

- Fenêtre : coordonnées de zones relatives à la fenêtre, positions de `Screen` en coordonnées d'écran ; zone sortant de la fenêtre refusée ; deux fenêtres empilées ; fenêtre sur un format sans `OVERLAY` puis écriture d'un format plein écran (efface tout) ; `ASSUME` ne modifie rien.
- EXFMT d'une fenêtre : seules ses zones sont saisissables ; une saisie scriptée sur une zone d'un format dessous est une erreur précise.
- `VALUES` : saisie vide quand `' '` est dans la liste ; saisie hors liste → scénario échoue « saisie refusée par l'écran » ; casse (`'o'` vs `'O'` : la liste est sensible à la casse sauf `lc` faux → majuscules, comme aujourd'hui).
- DDS : ligne de continuation `-` d'un littéral ; `+` d'un mot-clé ; ligne « condition + mot-clé » (`A  40 DSPATR(RI PC)`) s'applique à l'élément PRÉCÉDENT (attribut conditionné, pas la zone) ; commentaire `*` en colonne 7 ; ligne vide ; mot-clé inconnu → refus avec numéro de ligne ; `REFFLD` sans table → erreur nommant fichier/zone/format/ligne.
- `DATE`/`TIME` : horloge figée en test (`clock`) ; `EDTCDE(Y)` = JJ/MM/AA.
- Le fichier réel se teste seulement en local (recette) ; la CI ne dépend pas de `local/`.

---

## Partie 1 — Fenêtres dans le modèle et le simulateur

### Task 1: Le modèle accepte fenêtres, attributs, `ASSUME`, `USRRSTDSP`

**Files:**
- Create: `src/screens/definition-window.ts`
- Modify: `src/screens/definition.ts` (types `DisplayFormat`, `DisplayField`, `DisplayConstant` ; appel de la validation), `src/screens/protocol.ts` (types `Screen.window`, `Screen.underlying`)
- Test: `test/ecrans-fenetres-definition.test.js` (créer)

**Interfaces:**
- Produces (types) : `DisplayWindow { row: number; col: number; height: number; width: number; title?: string; border?: { color?: string; attributes: string[] }; noMsgLine: boolean }` ; `DisplayFormat.window?: DisplayWindow`, `DisplayFormat.assume: boolean`, `DisplayFormat.userRestore: boolean` ; `DisplayAttribute { attributes: string[]; color?: string; condition?: Condition }` ; `DisplayField.attributes?: DisplayAttribute[]`, `DisplayConstant.attributes?: DisplayAttribute[]` ; `Screen.window?: { row: number; col: number; height: number; width: number; title?: string }` ; `Screen.underlying?: Screen` (écran dessous, lui-même éventuellement une fenêtre avec son `underlying`).
- Produces (displays.json) : format `{ "window": { "row","col","height","width","title"?,"border"?: {"color"?,"attributes"?}, "noMsgLine"? }, "assume"?: bool, "userRestore"?: bool }` ; zone/constante `"attributes": [{ "attributes": ["HI","RI"], "color"?: "RED", "if"?: [...] }]` (mêmes conditions `if` que les zones). `normalizeWindow(raw, where): DisplayWindow` dans `definition-window.ts`.

- [ ] **Step 1: Tests rouges** (`ecrans-fenetres-definition.test.js`, via `normalizeDisplays` de `out/screens/definition`) : fenêtre valide normalisée (champs, défauts `noMsgLine`, `assume`/`userRestore` faux) ; fenêtre sortant de l'écran 24×80 → erreur ; zone d'un format fenêtre positionnée relativement à la fenêtre et refusée si elle sort de `height`×`width` (message avec le nom de zone) ; zone `row`/`col` d'un format fenêtre valides jusqu'au bord intérieur ; `window` mal formé (`height` non entier) → erreur précise ; `attributes` conditionnés acceptés sur zone et constante, `attributes` mal formé refusé ; `assume` sur un format sans zones accepté ; un format `assume` avec zones de saisie refusé.
- [ ] **Step 2: Lancer** `node scripts/check.js test/ecrans-fenetres-definition.test.js` — échecs attendus.
- [ ] **Step 3: Implémenter** la validation dans `definition-window.ts` (fonctions libres) et brancher dans `normalizeFormat` ; la validation de position d'une zone/constante dépend du format (écran 24×80 sinon fenêtre `height`×`width`).
- [ ] **Step 4: Relancer** — vert ; `npm run --silent check`.
- [ ] **Step 5: Commit** « Écrans : fenêtres, attributs, ASSUME et USRRSTDSP dans le modèle ».

### Task 2: Le simulateur empile les fenêtres

**Files:**
- Create: `src/screens/window.ts` (fonctions libres de pile et de composition de fenêtres)
- Modify: `src/screens/simulator.ts` (WRITE/READ d'un format fenêtre, `compose`), `src/screens/composition.ts` si nécessaire
- Test: `test/ecrans-fenetres-simulateur.test.js` (créer ; helper `runScreens` de `test/helpers.js:65` pour les scénarios)

**Interfaces:**
- Consumes: modèle de la tâche 1.
- Produces: pour un format fenêtre, `Screen.window` = géométrie + titre, `Screen.fields`/`constants` en **coordonnées d'écran** (origine de la fenêtre appliquée), `Screen.underlying` = écran composé dessous (jusqu'à la racine). Règles : un format fenêtre s'empile sur l'écran courant ; un format non fenêtre sans `OVERLAY` efface écran et fenêtres ; avec `OVERLAY` il s'ajoute et ferme les fenêtres ; un format `assume` n'altère rien et n'appelle pas `terminal.show` ; la lecture (READ/EXFMT) d'une fenêtre n'accepte que les zones de la fenêtre.

- [ ] **Step 1: Tests rouges** (scénarios `ScriptedTerminal` via les programmes RPG de test, voir `ecrans-bout-en-bout.test.js` pour le style) : EXFMT d'une fenêtre sur un écran liste → `shown` contient l'écran fenêtre avec `window` et `underlying.format` = liste ; zones d'une fenêtre positionnées `window.row + row - 1` ; saisie scriptée d'une zone de la fenêtre acceptée ; saisie scriptée d'une zone du format dessous → erreur contenant le nom de la zone et « dessous » ; deux fenêtres empilées (`underlying.underlying`) ; WRITE d'un format plein écran après une fenêtre → pile vidée ; `OVERLAY` plein écran après fenêtre → fenêtres fermées ; WRITE `assume` → `shown` inchangé.
- [ ] **Step 2: Lancer** — échecs attendus.
- [ ] **Step 3: Implémenter** : les fonctions de pile vivent dans `window.ts` ; `simulator.ts` ne grossit que de quelques lignes d'aiguillage (≤ 400 lignes).
- [ ] **Step 4: Relancer** — vert ; `npm run --silent check`.
- [ ] **Step 5: Commit** « Simulateur : pile de fenêtres, écran dessous, saisie limitée à la fenêtre ».

### Task 3: Sous-fichier dans une fenêtre

**Files:**
- Modify: `src/screens/composition.ts`, `src/screens/subfile.ts`/`subfile-calls.ts` si nécessaire, `src/screens/definition-subfile.ts` (validation fenêtre + sous-fichier), `src/screens/window.ts`
- Test: `test/ecrans-fenetres-sous-fichiers.test.js` (créer)

**Interfaces:**
- Consumes: tâches 1-2. Produces: un format contrôle (`SFLCTL`) portant `window` affiche la page du sous-fichier **dans la fenêtre** (lignes de la page en coordonnées d'écran, décalées par `window.row`), `SFLPAG` ≤ `window.height` moins les lignes occupées par les constantes/zones du contrôle (refus sinon, message précis) ; `READC`/`CHAIN`/`UPDATE` et la saisie scriptée par `lines`/`where` fonctionnent comme au 5a.

- [ ] **Step 1: Tests rouges** : EXFMT d'un contrôle de fenêtre avec 3 lignes chargées → `screen.subfile.rows` à des positions d'écran dans la fenêtre ; saisie `lines: [{ where: {…}, fields: { sel: '1' } }]` + `READC` rend la ligne choisie ; page de 6 sur une fenêtre trop petite → erreur de définition (fragment précis) ; `SFLEND` affiché dans la fenêtre ; sous-fichier de fenêtre sur écran liste dessous : l'écran dessous reste intact (`underlying.subfile` préservé).
- [ ] **Step 2: Lancer** — échecs attendus.
- [ ] **Step 3: Implémenter** en réutilisant `pageRows`/`subfileScreen` avec un décalage ; ne pas dupliquer la logique de page.
- [ ] **Step 4: Relancer** — vert ; `npm run --silent check`.
- [ ] **Step 5: Commit** « Simulateur : sous-fichier dans une fenêtre ».

### Task 4: `VALUES`, `DATE`/`TIME`, `SFLCSRRRN`, `SFLEND(*SCRBAR)` dans le modèle

**Files:**
- Modify: `src/screens/definition.ts`/`definition-subfile.ts`/`definition-window.ts` (validation), `src/screens/simulator.ts`/`input-values.ts`/`composition.ts` (comportement), `src/screens/protocol.ts`
- Test: `test/ecrans-champs-speciaux.test.js` (créer)

**Interfaces:**
- Produces (displays.json) : zone char `"values": ["", "2", "4"]` (liste sensible à la casse ; `" "` = blanc) ; zone système `{ "system": "DATE" | "TIME", "usage": "O", "row", "col", "editCode"?: "Y" }` (sans `name` ni type, longueur 8, hors AREA) ; contrôle `"cursorRrn": "NOMZONE"` (zone cachée numérique du format qui reçoit le rang) ; `end` accepte `"scrbar"` (pas de texte de fin). `ScreenSimulator` reçoit un 4ᵉ paramètre optionnel `clock?: () => Date` (pour `DATE`/`TIME`).
- Comportement : saisie hors `values` → l'écran se réaffiche avec message ligne 24 (le scénario scripté échoue « saisie refusée par l'écran : … ») ; `DATE` sans `editCode` = 6 chiffres AAMMJJ, avec `Y` = `JJ/MM/AA` ; `TIME` = `HH:MM:SS` ; `cursorRrn` reçoit le rang de la dernière ligne ciblée par `lines`, sinon 0 (à vérifier IBM i).

- [ ] **Step 1: Tests rouges** : `values` accepte une saisie listée et refuse les autres (fragments précis) ; blanc accepté si `""` listé ; `DATE` `Y` avec horloge figée 2026-03-04 → `04/03/26` ; `TIME` figé → `14:05:09` ; `cursorRrn` vaut 3 après une saisie sur la ligne 3, 0 sans saisie de ligne ; `end: "scrbar"` n'affiche pas de texte ; définitions invalides (valeur non chaîne, `cursorRrn` vers une zone inexistante ou non numérique, `system` inconnu) refusées avec message précis.
- [ ] **Step 2: Lancer** — échecs attendus.
- [ ] **Step 3: Implémenter** (nouveaux petits fichiers si un fichier approche 380 lignes).
- [ ] **Step 4: Relancer** — vert ; `npm run --silent check`.
- [ ] **Step 5: Commit** « Écrans : VALUES, zones DATE/TIME, SFLCSRRRN et SFLEND(*SCRBAR) ».

---

## Partie 2 — Import DDS

### Task 5: L'analyseur DDS en colonnes

**Files:**
- Create: `src/dds/parse.ts`, `src/dds/columns.ts` (découpage d'une ligne), `test/dds-analyse.test.js`, `test/dds-fixtures/` (sources DDS inventés, **jamais** le fichier réel)

**Interfaces:**
- Produces: `parseDds(source: string, path: string): DdsItem[]` avec `DdsItem { line: number; kind: 'file' | 'record' | 'field' | 'constant' | 'keywords'; conditions: { indicator: number; negated: boolean }[]; name?: string; referenced: boolean; length?: number; type?: string; decimals?: number; usage?: string; row?: number; col?: number; text?: string; keywords: { name: string; args?: string; line: number; conditions: { indicator: number; negated: boolean }[] }[] }`. Commentaires (`*` col. 7) et lignes vides ignorés ; littéral continué par `-` rassemblé ; mot-clé continué par `+` rassemblé ; une ligne « condition + mot-clé sans zone » s'ajoute aux mots-clés de l'élément PRÉCÉDENT avec sa condition ; erreurs de colonnes/syntaxe : `Error` français avec `path` et numéro de ligne.

- [ ] **Step 1: Tests rouges** (sources composés de style identique au DDS réel : format simple avec constantes, zone `R` + `REFFLD`, `OVERLAY`, `COLOR`, littéral sur deux lignes, mot-clé sur deux lignes `+`, condition `N40`, ligne `40 DSPATR(RI PC)`, format `SFL`/`SFLCTL` avec `SFLSIZ(0050)`, zone cachée `H`, `WINDOW(...)`/`WDWTITLE` à continuation `+`, commentaires) : éléments, noms, positions (ligne col.), longueur/type/décimales, conditions, mots-clés et leurs conditions ; `'Texte -\n  suite'` → un seul littéral ; indicateur hors 01-99 → erreur avec n° de ligne ; ligne trop courte ou colonne 6 ≠ `A` → erreur précise.
- [ ] **Step 2: Lancer** `node scripts/check.js test/dds-analyse.test.js` — échecs attendus.
- [ ] **Step 3: Implémenter** : disposition standard strictement (col. 6 `A`, 7 `*`, 7-9 conditionnement, 17 `R`, 19-28 nom, 29 `R` référence, 30-34 longueur, 35 type, 36-37 décimales, 38 usage, 39-41 ligne, 42-44 colonne, 45+ mots-clés).
- [ ] **Step 4: Relancer** — vert ; `npm run --silent check`.
- [ ] **Step 5: Commit** « DDS : analyseur de source en colonnes ».

### Task 6: Conversion DDS → modèle `displays.json`

**Files:**
- Create: `src/dds/convert.ts`, `src/dds/keywords.ts` (table des mots-clés reconnus/ignorés/refusés), `test/dds-conversion.test.js`

**Interfaces:**
- Consumes: `parseDds` (tâche 5), `normalizeDisplays` (existant), modèle des tâches 1-4.
- Produces: `importDds(source: string, fileName: string, resolveField: (file: string | undefined, field: string) => string | undefined, path: string): { [file: string]: DisplayFileDefinition }` — `resolveField` renvoie un type (`'char(10)'`, `'zoned(5:0)'`) ou `undefined` ; le résultat passe par `normalizeDisplays` (mêmes validations que `displays.json`). `ddsToRaw(...)` (intermédiaire testable) produit l'objet JSON brut.
- Mapping : `DSPSIZ(24 80 …)` ok (autre taille refusée) ; `INDARA` ; `CAnn`/`CFnn(nn 'texte')` → `keys` (texte ignoré) ; `OVERLAY` ; constantes (y compris continuées) ; zones `I/O/B/H` (type `A` → `char(n)`, `S` → `zoned(n:d)`, `P` → `zoned(n:d)` ; `B` refusé) ; `R` + `REFFLD(ZONE [FICHIER])` / `REF(*LIBL/F)` via `resolveField` (nom sans casse ni bibliothèque) ; conditions → `if` ; `SFL`/`SFLCTL(nom)`/`SFLSIZ`/`SFLPAG`/`SFLDSP`/`SFLDSPCTL`/`SFLCLR`/`SFLEND(*MORE|*SCRBAR)`/`SFLCSRRRN(&Z)` ; `VALUES(...)` ; `DATE`/`TIME` + `EDTCDE(Y)` ; `WINDOW(l c h w [*NOMSGLIN])`, `WDWBORDER`, `WDWTITLE`, `USRRSTDSP`, `ASSUME` ; `DSPATR`/`COLOR` conservés en `attributes` (conditionnés par la condition de la ligne) ; `PRINT` et `*DS3` ignorés ; tout autre mot-clé refusé : `mot-clé XXX non géré (format F, ligne N)`.

- [ ] **Step 1: Tests rouges** (sources de `test/dds-fixtures/`) : écran simple → définition attendue (comparer `normalizeDisplays` d'un JSON équivalent) ; `REFFLD` résolu ; `REFFLD` sans table → erreur nommant fichier, zone, format, ligne ; casse du nom de fichier ; `VALUES(' ' '2' '4')` ; `DATE EDTCDE(Y)` ; sous-fichier complet (SFL + SFLCTL + zone cachée + `SFLCSRRRN`) ; fenêtre (`WINDOW`, `WDWBORDER((*COLOR BLU) (*DSPATR RI))`, `WDWTITLE((*TEXT ' X ') (*COLOR WHT))`, `USRRSTDSP`) ; `ASSUME` avec constante ; attribut conditionné ne conditionne pas la zone ; `PRINT` et `DSPSIZ(24 80 *DS3)` acceptés ; `DSPSIZ(27 132)` et un mot-clé inconnu (`CHKMSGID`) refusés avec n° de ligne ; deux formats de même nom refusés.
- [ ] **Step 2: Lancer** — échecs attendus.
- [ ] **Step 3: Implémenter** la conversion vers l'objet brut puis `normalizeDisplays` ; la table des mots-clés vit dans `keywords.ts`.
- [ ] **Step 4: Relancer** — vert ; `npm run --silent check`.
- [ ] **Step 5: Commit** « DDS : conversion vers le modèle d'écran (fenêtres, sous-fichiers, VALUES, DATE/TIME) ».

### Task 7: Le contexte découvre les `*.dspf`

**Files:**
- Modify: `src/context.ts` (`loadContextFromFolder`), `src/extension.ts` (affiche les avertissements dans le canal « RPGLE Output » si le contexte en porte)
- Create: `test/dds-contexte.test.js`

**Interfaces:**
- Consumes: `importDds` (tâche 6). Produces: `loadContextFromFolder` charge d'abord `tables.json`, puis tout `*.dspf` du dossier (nom du fichier écran = nom du fichier sans extension, en majuscules) ; `REFFLD` résolu par les colonnes des tables du contexte ; `displays.json` l'emporte en cas de conflit de nom et ajoute `ExecutionContext.warnings?: string[]` (« fichier écran X défini dans displays.json et X.dspf : displays.json retenu ») ; un `.dspf` invalide fait échouer le chargement avec le chemin du fichier dans le message.

- [ ] **Step 1: Tests rouges** (dossier temporaire créé par le test) : `.dspf` + `tables.json` → `context.displays['X']` ; `.dspf` sans table pour `REFFLD` → erreur avec chemin et ligne ; conflit avec `displays.json` → `displays.json` retenu + avertissement ; dossier sans `.dspf` : comportement inchangé ; extension en majuscules `.DSPF` acceptée.
- [ ] **Step 2: Lancer** — échecs attendus.
- [ ] **Step 3: Implémenter** ; `context.ts` ne doit pas dépasser 400 lignes (créer `src/dds/load.ts` si besoin).
- [ ] **Step 4: Relancer** — vert ; `npm run --silent check`.
- [ ] **Step 5: Commit** « Contexte : découverte des fichiers écran DDS (*.dspf) ».

### Task 8: Bout en bout, recette locale et documentation

**Files:**
- Create: `packages/rpgle-test/test/fixtures/ddsctx/` (DDS inventé reproduisant liste + sous-fichier + popup de confirmation + fenêtre de sélection avec sous-fichier + `BLANKFMT`, `tables.json`), `packages/rpgle-test/test/fixtures/liste.rpgle` (programme : liste → option 4 → confirmation → retour), `packages/rpgle-test/test/dds.test.js`, `scripts/check-dds.js` (recette locale)
- Modify: `packages/rpgle-test/README.md`, `docs/superpowers/specs/2026-10-10-ecrans-design.md` (renvoi : « source DDS » n'est plus un non-objectif), `CLAUDE.md` si une ligne de carte du code est nécessaire (`src/dds/`)

**Interfaces:**
- Consumes: tout ce qui précède. Produces: `node scripts/check-dds.js [dossier]` (défaut `local/dds`) : importe chaque `*.dspf` avec le `tables.json` voisin, affiche « importé : N formats » ou l'erreur (n° de ligne) ; sans `*.dspf` : message « rien à importer » et code 0 ; jamais appelé par `check`.

- [ ] **Step 1: Test rouge** (`dds.test.js`, Vitest) : `rpg.load('liste.rpgle', { context: 'fixtures/ddsctx', screens: [...] })` ; le scénario joue : écran liste (3 lignes) → saisie `lines` option `4` + F… → fenêtre de confirmation avec saisie `O` + Entrée → retour à la liste ; assertions : `pgm.shown` contient la fenêtre avec `window` et `underlying.format` = liste, la table `CLIENTS` n'a plus la ligne supprimée (`table()`), les zones de la fenêtre aux positions d'écran attendues ; saisie `X` hors `VALUES` → le scénario échoue (« saisie refusée par l'écran ») ; fenêtre de sélection avec sous-fichier : choix `1` renvoie le client.
- [ ] **Step 2: Lancer** `npx vitest run --root packages/rpgle-test` — échecs attendus.
- [ ] **Step 3: Implémenter** les fixtures et `scripts/check-dds.js` ; README : section « Écrans DDS » (dossier de contexte avec `*.dspf` + `tables.json`, mots-clés pris en charge, refus explicites, attributs cosmétiques sans effet en test) ; mettre à jour le spec 5a.
- [ ] **Step 4: Relancer** — vert ; `npm run --silent check` ; lancer `node scripts/check-dds.js` sur `local/dds` : le résultat (importé, ou erreur avec n° de ligne) va dans le rapport sans copier de contenu du fichier réel.
- [ ] **Step 5: Commit** « DDS : scénario de bout en bout, recette locale et documentation ».

---

## Self-review

- Couverture du design : fenêtres modèle/simulateur (T1-T3), VALUES/DATE/TIME/SFLCSRRRN/*SCRBAR (T4), analyseur colonnes et continuations (T5), mapping et refus explicites (T6), découverte dans le contexte et conflit avec `displays.json` (T7), bout en bout et recette locale (T8). Hors périmètre respecté : pas de rendu panneau, pas de PF/LF.
- Un seul chemin d'exécution : garanti par `importDds` → `normalizeDisplays`.
- Écart de croquis du design : la conversion passe par un objet brut `displays.json` plutôt que par un second constructeur de modèle.
- Limite : la recette locale a besoin d'un `tables.json` voisin du `.dspf` (types de `REFFLD`) ; sans lui, l'import du fichier réel s'arrête avec l'erreur explicite.
