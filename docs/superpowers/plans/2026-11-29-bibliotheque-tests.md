# Bibliothèque de tests RPGLE (fonctionnel) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Un paquet `rpgle-test` (Vitest) qui exécute un programme RPGLE entier avec tables, bouchons et scénario d'écrans, plus les commandes VS Code « tester » et « tester (voir) ».

**Architecture:** le moteur gagne trois petites API (`Interpreter.call`, journal des appels de bouchons, accès aux tables). `packages/rpgle-test` (JS, CommonJS, workspace npm) les enveloppe : `rpg.load()` → `pgm.call()`, matchers `toEqualRpg`/`toThrowRpg`. L'extension lance `vitest run` en processus fils ; le mode « voir » rejoue dans le panneau 5b une trace d'écrans écrite par le paquet (aucun aller-retour synchrone avec VS Code).

**Tech Stack:** TypeScript (moteur, extension), JS CommonJS (paquet), Vitest, `node:test` pour les tests du moteur, Node 24.

**Spec:** `docs/superpowers/specs/2026-11-29-bibliotheque-tests-design.md`

## Global Constraints

- Tout ce qui n'est pas supporté est refusé explicitement, jamais approximé ; messages en français.
- Aucun fichier de `src/` ni de `test/*.test.js` > 400 lignes (`npm run check-size`) ; viser ≤ 380 pour les tests.
- Moteur : fonctions libres, état en premier paramètre ; tests `node:test` dans `test/<domaine>.test.js` avec `require('./helpers')`.
- Décimaux jamais comparés en `number` JS ; char strict (blancs de fin significatifs) ; erreurs IBM i par code d'état.
- Convention : `QRPGLE/x.rpgle` ↔ `JSTEST/x.test.js` (même nom de base).
- Mode headless par défaut ; panneau seulement à la demande.
- Messages de commit en français, terminés par `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>` ; branche `feat/bibliotheque-tests` ; pas de fusion sans demande ; ne jamais committer `skills/`.
- Contrôle avant chaque commit de code : `npm run --silent check`.

## Review Focus

- Décimal à plus de 15 chiffres significatifs (le moteur stocke des `number`) : `toEqualRpg` doit refuser explicitement, pas comparer à tort.
- Char : `'AB'` vs `'AB  '` doit échouer avec `toEqualRpg` strict ; les paramètres char en entrée plus longs que leur déclaration sont tronqués comme en RPG (comportement du moteur, ne pas masquer).
- Un test ne doit pas polluer le suivant : deux `rpg.load` successifs ne partagent aucune donnée de table (copie profonde des tables fournies).
- Bouchon appelé sans cas correspondant, table inconnue, étape d'écran non consommée : erreur nette, pas de test vert silencieux.
- `.rpgle` introuvable ou fichier de test absent côté commande VS Code : message clair, pas d'exception brute.

---

### Task 1: Le moteur expose appel, journal des bouchons et tables

**Files:**
- Modify: `src/interpreter/index.ts`, `src/interpreter/state.ts` (champ `mockCalls`), `src/interpreter/calls.ts:~166` (enregistrement à l'entrée de la branche bouchon)
- Test: `test/bibliotheque-moteur.test.js` (créer)

**Interfaces:**
- Produces: `Interpreter.call(ast: ProgramNode, args: any[]): any[]` (valeurs finales des paramètres, dans l'ordre ; accepte un programme sans paramètre) ;
  `Interpreter.mockCalls: { program: string; args: { name: string; value: any }[] }[]` (ordre chronologique, nom en majuscules, une entrée par appel de bouchon même si le bouchon échoue ensuite) ;
  `Interpreter.tables: ExecutionContext['tables']` (l'objet du contexte, muté en place par les écritures).

- [ ] **Step 1: Écrire les tests rouges** — `call renvoie les paramètres finaux` (programme `dcl-pi *n; a packed(7:2); end-pi; a = a * 2;` appelé avec `[5.5]` → `[11]`), `mockCalls enregistre nom et paramètres` (programme appelant un bouchon `CALCTAX(100)` : une entrée `{program:'CALCTAX', args:[{name:..., value:100}]}`), `mockCalls contient l'appel dont le bouchon lève une erreur`, `tables reflète un INSERT SQL et un WRITE natif` (vérifier d'abord que les deux modifient `context.tables[X].data` ; si le WRITE natif passe par une copie, l'exposer correctement et le dire dans le message de commit).
- [ ] **Step 2: `node scripts/check.js test/bibliotheque-moteur.test.js`** — attendu : échecs « call is not a function ».
- [ ] **Step 3: Implémenter** `call` (appelle `runProgram(this.state, ast, args)` sans la garde d'`execute`), `mockCalls` (tableau dans `InterpreterState`, alimenté dans `calls.ts` avec `callText`'s source : `proto.parameters[i].name` et `args[i]`), getter `tables`.
- [ ] **Step 4: `node scripts/check.js test/bibliotheque-moteur.test.js`** — attendu : vert.
- [ ] **Step 5: `npm run --silent check`, puis commit** « Moteur : Interpreter.call, journal des appels de bouchons, accès aux tables ».

### Task 2: Squelette du paquet, `rpg.load` et `pgm.call`

**Files:**
- Modify: `package.json` (racine : `"workspaces": ["packages/*"]`, devDependency `vitest`, script `test:lib`), `scripts/check.js` (lance aussi `npm run --silent test:lib` après les tests du moteur, sortie tronquée comme les autres), `.vscodeignore` (exclure `packages/`)
- Create: `packages/rpgle-test/package.json` (`name: "rpgle-test"`, `version: "0.1.0"`, `license: "UNLICENSED"`, `main: "src/index.js"`), `packages/rpgle-test/src/index.js`, `packages/rpgle-test/src/program.js`, `packages/rpgle-test/vitest.config.js`, `packages/rpgle-test/test/call.test.js`, `packages/rpgle-test/test/fixtures/double.rpgle`
- Test: `packages/rpgle-test/test/call.test.js`

**Interfaces:**
- Consumes: `Interpreter.call` (Task 1) ; `Lexer`, `Parser`, `Interpreter` depuis `../../../out/` (chemin relatif au paquet, via `path.join(__dirname, ...)`).
- Produces: `rpg.load(file: string, options?: LoadOptions): Program` ; `Program.call(params?: { [name: string]: number | string }): Promise<{ params: { [name: string]: any }; output: string[] }>` ; `output` = lignes DSPLY sans préfixe, `readableDsply` actif. `LoadOptions` démarre vide et grossit aux tâches 4 et 5.

- [ ] **Step 1: Test rouge** `call.test.js` : `it('renvoie les paramètres finaux et les DSPLY')` avec `fixtures/double.rpgle` (reprend le programme de la Task 1 + `dsply 'ok';`) : `await rpg.load(fixture).call({ A: 5.5 })` → `params.A` vaut `11`, `output` égal `['ok']`.
- [ ] **Step 2: Lancer** `npx vitest run --root packages/rpgle-test` — attendu : échec (module absent).
- [ ] **Step 3: Implémenter** le paquet. Le paquet parse le source pour connaître `ast.parameters` ; entrée : paramètre numérique donné en chaîne → converti en nombre, paramètre absent → valeur par défaut du type, nom inconnu → erreur `paramètre X inconnu`. `file` résolu par rapport à `process.cwd()`.
- [ ] **Step 4: Relancer** — attendu : vert ; `npm run --silent check` vert (le contrôle exécute maintenant le paquet).
- [ ] **Step 5: Commit** « Paquet rpgle-test : rpg.load et pgm.call ».

### Task 3: Matchers `toEqualRpg` et `toThrowRpg`

**Files:**
- Create: `packages/rpgle-test/src/matchers.js`, `packages/rpgle-test/src/setup.js` (appelle `expect.extend(matchers)` ; à placer dans `setupFiles` de Vitest), `packages/rpgle-test/test/matchers.test.js`
- Modify: `packages/rpgle-test/vitest.config.js` (`setupFiles`), `packages/rpgle-test/src/index.js` (exporte `matchers`)

**Interfaces:**
- Produces: `expect(v).toEqualRpg(expected: string | number)` ; `expect(fn).toThrowRpg(status: string)` (fn sync ou async ; le code d'état est celui de `RpgError` du moteur, ex. `'00102'`, comparé à 5 chiffres).

- [ ] **Step 1: Tests rouges** `matchers.test.js` : `toEqualRpg('120.05')` accepte `120.05` ; `'0'` égale `0` et `'0.00'` égale `0` (échelle non significative) ; `'0.30'` n'égale pas `0.1 + 0.2` (échec attendu : le test vérifie que l'assertion lève) ; chaîne char : `'AB'` ≠ `'AB  '` ; expected à plus de 15 chiffres significatifs → erreur « précision non garantie » ; `toThrowRpg('00102')` passe sur une erreur de ce statut, échoue sur un autre statut et sur une erreur sans statut.
- [ ] **Step 2: Lancer** vitest — attendu : échecs.
- [ ] **Step 3: Implémenter** : nombre → comparaison de `String(actual)` à l'attendu normalisé (zéros de fin retirés) ; chaîne → égalité stricte ; messages d'échec en français montrant attendu/obtenu entre guillemets pour que les blancs soient visibles. Trouver où le statut vit sur `RpgError` (`grep -n "class RpgError" src`).
- [ ] **Step 4: Relancer** — vert.
- [ ] **Step 5: Commit** « rpgle-test : matchers toEqualRpg et toThrowRpg ».

### Task 4: Tables et bouchons

**Files:**
- Modify: `packages/rpgle-test/src/index.js`, `packages/rpgle-test/src/program.js`
- Create: `packages/rpgle-test/src/context.js`, `packages/rpgle-test/test/context.test.js`, `packages/rpgle-test/test/fixtures/remise.rpgle`

**Interfaces:**
- Consumes: `Interpreter.mockCalls`, `Interpreter.tables` (Task 1) ; `loadContextFromFolder` du moteur.
- Produces: `LoadOptions.tables?: { [name]: TableDefinition }` (format de `tables.json`), `LoadOptions.programs?: { [name]: ProgramMock | { returns?: any; set?: object } }` (`returns`/`set` = raccourci d'un cas unique sans `when`), `LoadOptions.context?: string` (dossier chargé par `loadContextFromFolder`, surchargé par `tables`/`programs`) ; `Program.calls(name: string): { [param: string]: any }[]` (paramètres de chaque appel du bouchon, nom insensible à la casse) ; `Program.table(name: string): any[]` (lignes courantes).

- [ ] **Step 1: Tests rouges** : un programme `remise.rpgle` appelle le bouchon `CALCTAX` et écrit dans la table `CLIENTS` ; les tests vérifient `calls('CALCTAX')` (longueur et paramètres), `table('CLIENTS')` après l'appel, **isolation** (deux `load` successifs avec le même objet `tables` : la 2ᵉ exécution part des données d'origine), table inconnue dans `table('X')` → erreur, clé de `tables`/`programs` inutilisée par le programme → pas d'erreur (seule `table()` sur nom inconnu échoue), `context: dossier` chargé.
- [ ] **Step 2: Lancer** vitest — attendu : échecs.
- [ ] **Step 3: Implémenter** : copie profonde (`structuredClone`) des tables fournies à chaque `load` ; normalisation des raccourcis `returns`/`set`.
- [ ] **Step 4: Relancer** — vert ; `npm run --silent check`.
- [ ] **Step 5: Commit** « rpgle-test : tables, bouchons et espions d'appels ».

### Task 5: Scénario d'écrans strict

**Files:**
- Modify: `src/screens/scripted-terminal.ts` (getter public `remaining: number` : étapes non consommées), `packages/rpgle-test/src/program.js`
- Create: `packages/rpgle-test/src/screens.js`, `packages/rpgle-test/test/screens.test.js`, `packages/rpgle-test/test/fixtures/saisie.rpgle`
- Test: `test/ecrans-scenario-restant.test.js` (moteur, le getter)

**Interfaces:**
- Produces: `LoadOptions.screens?: ScriptedEntry[]` (format 5a : `{ format, file?, key?, fields?, lines? }`) ; `LoadOptions.displays?` ou via `context` (définitions d'écrans, format de `displays.json`). `Program.call` lève `scénario d'écrans : N étape(s) non consommée(s)` si des étapes restent à la fin ; un écran sans étape correspondante lève déjà (ScriptedTerminal).
- Produces (pour Task 7) : `Program.shown: Screen[]` (écrans affichés ou attendus, dans l'ordre, du dernier `call`).

- [ ] **Step 1: Tests rouges** : moteur — `remaining` vaut 1 puis 0 après lecture ; paquet — programme qui affiche un format et lit `ENTER` avec `fields` → la variable reçoit la saisie ; étape en trop → erreur « non consommée » ; écran sans étape → erreur du terminal scripté propagée ; `shown` contient le format affiché.
- [ ] **Step 2: Lancer** (`node scripts/check.js test/ecrans-scenario-restant.test.js`, puis vitest) — échecs.
- [ ] **Step 3: Implémenter** : même câblage que `test/helpers.js:65-75` (un `ScreenSimulator` par fichier sur un `ScriptedTerminal` partagé), enveloppe de terminal enregistrant chaque `Screen` vu par `show` et `input` dans `shown`.
- [ ] **Step 4: Relancer** — vert ; `npm run --silent check`.
- [ ] **Step 5: Commit** « rpgle-test : scénario d'écrans strict ».

### Task 6: Commande VS Code « RPGLE : tester ce fichier »

**Files:**
- Create: `src/testing/locate.ts` (sans dépendance à `vscode`), `src/testing/run-tests.ts` (spawn, avec `vscode` en dehors de la logique pure), `test/lancement-tests.test.js`
- Modify: `src/extension.ts` (enregistre `rpgle.test`), `package.json` (`contributes.commands`, menu éditeur pour `.rpgle`/`.rpgleinc` comme les commandes existantes)

**Interfaces:**
- Produces: `findTestFile(rpgPath: string): string` — `…/QRPGLE/x.rpgle` → `…/JSTEST/x.test.js` (dossier parent commun) ; lève `Error` en français si le fichier source n'est pas dans un dossier `QRPGLE` ou si le test n'existe pas.
- Produces: `buildTestCommand(testFile: string, env?: NodeJS.ProcessEnv): { cmd: string; args: string[]; cwd: string; env: NodeJS.ProcessEnv }` — `npx vitest run <testFile>` avec `cwd` = racine du projet (parent de `JSTEST`).

- [ ] **Step 1: Tests rouges** (répertoire temporaire créé par le test) : mapping nominal, casse du dossier (`qrpgle` accepté), source hors `QRPGLE` → erreur, test manquant → erreur nommant le fichier attendu, `buildTestCommand` (cwd et argument).
- [ ] **Step 2: Lancer** — échecs.
- [ ] **Step 3: Implémenter** `locate.ts` ; `run-tests.ts` lance le processus fils, diffuse stdout/stderr dans un canal « RPGLE Tests », affiche un message succès/échec selon le code de sortie ; erreurs de `findTestFile` affichées par `showErrorMessage`.
- [ ] **Step 4: Relancer** — vert ; `npm run --silent check`. Vérification manuelle à noter dans le message de commit : F5, ouvrir un `.rpgle` sous `QRPGLE/`, lancer la commande.
- [ ] **Step 5: Commit** « Commande rpgle.test : lancer les tests JSTEST du fichier courant ».

### Task 7: Mode « voir » (dernière tâche, reportable si bloquée)

**Files:**
- Create: `packages/rpgle-test/src/trace.js`, `packages/rpgle-test/test/trace.test.js`, `src/testing/replay.ts` (partie `vscode` : panneau et pauses)
- Modify: `packages/rpgle-test/src/program.js` (écrit la trace), `src/extension.ts` + `package.json` (commande `rpgle.testSee`), `src/testing/run-tests.ts`

**Interfaces:**
- Produces: si `process.env.RPGLE_TRACE_FILE` est défini, chaque `Program.call` ajoute une ligne JSON `{ program: string; screens: Screen[] }` à ce fichier (aucune trace sinon).
- Produces: `readTrace(file: string): { program: string; screens: Screen[] }[]` dans `src/testing/trace-read.ts` (sans `vscode`, testé côté moteur : fichier absent → `[]`, ligne invalide → `Error` nommant la ligne).
- Produces: commande `rpgle.testSee` = `rpgle.test` avec `RPGLE_TRACE_FILE` dans un fichier temporaire ; à la fin du processus, rejoue chaque écran dans `PanelHost` (`send({ type: 'show', screen })`) suivi d'un `showInformationMessage('<programme> — écran i/n', 'Suivant', 'Arrêter')` ; « Arrêter » ou panneau fermé interrompt le rejeu.

- [ ] **Step 1: Tests rouges** : paquet — trace écrite quand la variable est définie, absente sinon, une ligne par `call` ; `readTrace` (cas ci-dessus).
- [ ] **Step 2: Lancer** — échecs.
- [ ] **Step 3: Implémenter** ; `replay.ts` réutilise `PanelHost` tel quel (aucune modification du panneau).
- [ ] **Step 4: Relancer** — vert ; `npm run --silent check` ; vérification manuelle F5 avec `fichiers_test/ecran_commande.rpgle` dupliqué en test.
- [ ] **Step 5: Commit** « Commande rpgle.testSee : rejeu du scénario dans le panneau 5250 ».

---

## Self-review

- Couverture du design : fonctionnel (T1–T5), matchers fidèles (T3), commande VS Code (T6), voir en dernier (T7), séparation du paquet (T2), erreurs strictes (T4/T5). Hors périmètre respecté : pas de procédure isolée, pas de publication.
- Écarts assumés avec le croquis du design : `screens` est la liste `ScriptedEntry` du 5a (pas un objet par fichier) ; `tables` reprend le format `tables.json` (colonnes et types nécessaires au moteur) ; résultats affichés dans le canal « RPGLE Tests » (le Test Explorer de l'extension Vitest montre les mêmes tests sans que notre commande le pilote).
- Limite connue : le moteur stocke les décimaux en `number` ; `toEqualRpg` refuse au-delà de 15 chiffres significatifs plutôt que de comparer à tort.
