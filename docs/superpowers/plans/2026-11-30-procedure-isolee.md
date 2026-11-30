# Test d'une procédure isolée Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `pgm.proc('CALCREMISE').call(args)` exécute une procédure d'un programme RPGLE sans lancer son corps, avec les globales initialisées comme au démarrage ; `pgm.session()` garde l'état entre plusieurs appels.

**Architecture:** le moteur sépare l'initialisation du programme (`initProgram`) de l'exécution du corps ; `Interpreter.callProc` initialise une fois par instance puis appelle la procédure avec des valeurs déjà évaluées. Le paquet `rpgle-test` enveloppe cela : un `Interpreter` neuf par appel (état reconstruit), ou un seul pour une session.

**Tech Stack:** TypeScript (moteur, `node:test`), JS CommonJS (paquet, Vitest).

**Spec:** `docs/superpowers/specs/2026-11-30-procedure-isolee-design.md`

## Global Constraints

- Tout ce qui n'est pas supporté est refusé explicitement, jamais approximé ; messages en français.
- Un seul chemin d'initialisation : `runProgram` et `callProc` partagent `initProgram` (pas de copie du code de démarrage).
- Aucun fichier de `src/` ni de `test/*.test.js` > 400 lignes (viser ≤ 380 pour les tests) ; fonctions libres, état en premier paramètre.
- Les 1011 tests du moteur et les 52 du paquet restent verts après chaque tâche (`npm run --silent check`).
- Matchers et conventions du paquet inchangés : clés de `params` en MAJUSCULES, noms insensibles à la casse, entrées `number`/chaîne converties au type, décimaux jamais comparés en `number` JS.
- TDD : constater le ROUGE avant d'implémenter ; tests d'échec avec fragment de message précis, jamais « n'importe quelle erreur ».
- Commits en français, terminés par `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>` ; branche `feat/procedure-isolee` ; pas de fusion sans demande ; ne jamais committer `skills/`, `.vscode/launch.json`, `scripts/demo-sous-fichier.js`.

## Review Focus

- Procédure appelée avant toute initialisation (fichiers non ouverts) : l'initialisation doit avoir lieu, sinon un `chain` échouerait sans explication.
- `*INZSR` qui échoue ou qui modifie une globale : l'erreur remonte, et la globale modifiée est visible par la procédure.
- Deux `proc().call()` consécutifs sans session : le second ne voit RIEN du premier (variable globale, `static`, ligne écrite dans une table).
- Même appel dans une session : la globale et le `static` modifiés par le premier appel sont visibles par le second.
- Paramètre par référence : la valeur finale revient dans `params` ; paramètre `const` ou par valeur : la valeur d'entrée revient inchangée.
- Procédure inconnue, trop d'arguments, argument requis manquant, paramètre DS : erreurs françaises précises.
- Une procédure qui fait `return` sans valeur, ou sans `returnType` : `value` vaut `undefined`, pas d'erreur.

---

### Task 1: Le moteur sépare l'initialisation et expose `callProc`

**Files:**
- Modify: `src/interpreter/program.ts` (extraire `initProgram`, `finishProgram` de `runProgram` ; ajouter `callProcFromTest`), `src/interpreter/index.ts` (`Interpreter.callProc`), `src/interpreter/state.ts` (indicateur `initialized`)
- Test: `test/procedure-isolee.test.js` (créer)

**Interfaces:**
- Produces: `Interpreter.callProc(ast: ProgramNode, name: string, args: any[]): { value: any; params: any[] }` — `params` = valeur finale de chaque paramètre déclaré par la procédure, dans l'ordre (par référence : modifiée ; const/valeur : entrée) ; `value` = valeur de retour (`undefined` si aucune). La première invocation sur une instance exécute `initProgram` (déclarations, fichiers, procédures, prototypes, `*INZSR`) ; les suivantes réutilisent l'état. `Interpreter.finish(): void` libère les verrous et ferme les fichiers écran ouverts (la fin de `runProgram`) ; à appeler après le dernier `callProc` ; idempotent.
- Produces (interne) : `initProgram(s, ast, args: any[]): void` appelé par `runProgram` (comportement identique à aujourd'hui) et par `callProc` (avec `args = []` : les paramètres du programme principal ne sont pas passés ; décider et tester ce qu'ils valent : défaut de leur type).

- [ ] **Step 1: Tests rouges** (`test/procedure-isolee.test.js`, helpers `parse`/`Interpreter` de `./helpers`) : `callProc renvoie la valeur de retour` (procédure `dcl-proc double; dcl-pi *n int(10); n int(10) const; end-pi; return n * 2;` → `value` 14 pour `[7]`) ; `le corps du programme n'est pas exécuté` (un `dsply` dans le corps n'apparaît pas) ; `*INZSR est exécuté et ses globales sont visibles` ; `une valeur inz globale est visible` ; `paramètre par référence rendu modifié` (`params[0]` modifié) et `const rendu inchangé` ; `deux callProc sur la même instance conservent une globale modifiée` ; `procédure inconnue` → erreur contenant `Procédure non trouvée: X` ; `trop d'arguments` et `argument requis manquant` → erreurs françaises (réutiliser `checkArgumentCount`) ; `paramètre DS refusé` (message existant de `checkDsParameters`) ; `un chain dans la procédure lit une table du contexte` (fichier ouvert par l'initialisation) ; `finish est idempotent`.
- [ ] **Step 2: `node scripts/check.js test/procedure-isolee.test.js`** — attendu : échecs « callProc is not a function ».
- [ ] **Step 3: Implémenter.** Extraire de `runProgram` tout ce qui précède l'exécution du corps (variables de base, paramètres du programme, fichiers, première passe de déclarations, `openDisplayFiles`, `*INZSR`, `rememberGlobals`) dans `initProgram`, et la fin (`s.subroutines.pop()`, `release()`, `closeDisplayFiles`) dans `finishProgram` ; `runProgram` les enchaîne et garde le même comportement (try/finally et `failing` inclus). Pour l'appel : arguments déclarés comme variables globales temporaires aux noms réservés (ex. `__proc_arg0`) et passés à `callProcedure` sous forme d'`ExpressionNode` identifiant, afin de réutiliser sans changement les contrôles d'arité, de référence et le retour par référence ; relire leurs valeurs finales puis les supprimer. Ne pas dupliquer la logique de `callProcedure`.
- [ ] **Step 4: Relancer le test ciblé** — attendu : vert ; puis `npm run --silent check` (les 1011 tests existants prouvent que `runProgram` est inchangé).
- [ ] **Step 5: Commit** « Moteur : initProgram séparé, Interpreter.callProc et finish ».

### Task 2: Le paquet appelle une procédure isolée

**Files:**
- Modify: `packages/rpgle-test/src/program.js` (extraire la conversion d'arguments de `call` en fonction partagée ; ajouter `proc`), `packages/rpgle-test/src/index.js` si nécessaire
- Create: `packages/rpgle-test/src/procedure.js`, `packages/rpgle-test/test/proc.test.js`, `packages/rpgle-test/test/fixtures/service.rpgle`

**Interfaces:**
- Consumes: `Interpreter.callProc`, `Interpreter.finish` (Task 1).
- Produces: `Program.proc(name: string): { call(args?: { [name: string]: number | string }): Promise<{ value: any; params: { [NAME: string]: any }; output: string[] }> }` ; `Program.calls/table/variable/shown` reflètent le dernier `proc().call` (même sémantique que `call()`) ; chaque appel crée un `Interpreter` neuf (état reconstruit) puis appelle `finish()`. Nom de procédure insensible à la casse ; inconnue → erreur `procédure X inconnue` listant les procédures du programme ; paramètre inconnu → `paramètre X inconnu`.

- [ ] **Step 1: Tests rouges** (`proc.test.js`, fixture `service.rpgle` : globale `total` modifiée, table `CLIENTS` lue par `chain`, `*INZSR` qui initialise une globale, un `static`) : valeur de retour et `params` ; paramètre `*nopass` omis → `undefined` dans `params`, paramètre requis du milieu omis → erreur explicite ; conversion chaîne→nombre et date ISO comme `call()` ; **isolation** : deux `proc().call()` consécutifs, le second ne voit ni la globale ni le `static` ni la ligne écrite par le premier ; `variable('total')` après l'appel ; `calls()` d'un bouchon `EXTPROC` appelé par la procédure ; `toThrowRpg` sur une erreur RPG levée dans la procédure (statut conservé) ; procédure inconnue (fragment `procédure NOPE inconnue`) ; `proc()` insensible à la casse.
- [ ] **Step 2: Lancer** `npx vitest run --root packages/rpgle-test` — attendu : échecs `pgm.proc is not a function`.
- [ ] **Step 3: Implémenter** `proc` (signature ci-dessus) en réutilisant la construction du contexte et des écrans de `call` ; extraire la conversion des paramètres (`convertParam`, valeurs omises) en fonction partagée entre `call` et `proc` plutôt que de la copier.
- [ ] **Step 4: Relancer** — vert ; `npm run --silent check`.
- [ ] **Step 5: Commit** « rpgle-test : pgm.proc().call, procédure isolée ».

### Task 3: `pgm.session()` et documentation

**Files:**
- Modify: `packages/rpgle-test/src/procedure.js`, `packages/rpgle-test/src/program.js`, `packages/rpgle-test/README.md`
- Test: `packages/rpgle-test/test/session.test.js` (créer)

**Interfaces:**
- Consumes: `Program.proc` (Task 2), `Interpreter.callProc`/`finish` (Task 1).
- Produces: `Program.session(): Session` avec `Session.proc(name)` (même forme que `Program.proc` mais sur l'état partagé), `Session.variable(name)`, `Session.calls(name)`, `Session.table(name)`, `Session.output: string[]` (cumul des DSPLY), `Session.close(): void` (appelle `finish`, idempotent ; seul `proc().call` après `close` → erreur `session fermée` ; `variable/table/calls/output` restent lisibles). Deux sessions du même `Program` sont indépendantes.

- [ ] **Step 1: Tests rouges** (`session.test.js`, fixture `service.rpgle`) : `une globale modifiée par le 1er appel est vue par le 2e` ; `un static compté sur trois appels` (1, 2, 3) ; `sans session le compteur repart de 1` (contraste) ; `deux sessions sont indépendantes` ; `table()` voit les écritures cumulées de la session ; `calls()` cumule les appels de bouchon ; `close` puis `proc().call` → erreur `session fermée` ; `close` idempotent.
- [ ] **Step 2: Lancer** vitest — attendu : échecs `session is not a function`.
- [ ] **Step 3: Implémenter** `session` : un seul `Interpreter` (et un seul contexte copié en profondeur) pour la durée de la session. README : section « Tester une procédure isolée » (exemple `pgm.proc` / `pgm.session()`, ce qui est initialisé, isolation par défaut, limites : pas de `NOMAIN`, pas de bouchon pour une procédure du même programme, paramètres DS refusés).
- [ ] **Step 4: Relancer** — vert ; `npm run --silent check`.
- [ ] **Step 5: Commit** « rpgle-test : pgm.session() pour les appels avec état ».

---

## Self-review

- Couverture du design : `proc().call` et initialisation au démarrage (T1/T2), isolation par défaut (T2), `session()` (T3), erreurs strictes (T1/T2), non-objectifs respectés (pas de NOMAIN, pas de bouchon de procédure locale, DS refusé). Documentation en T3.
- Un seul chemin d'initialisation : garanti par la contrainte globale et testé indirectement par les 1011 tests existants.
- Limite connue : la récupération des paramètres par référence passe par des variables globales temporaires `__proc_argN` ; le constructeur peut choisir un autre moyen s'il garde les mêmes contrôles qu'un appel interne.
