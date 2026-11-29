# Panneau 5250 interactif (5b) — conception

Prolonge `2026-10-10-ecrans-design.md` (5a, §4 « Panneau ») et `2026-11-28-sous-fichiers-design.md`.
Seul ce qui précise ou change ces deux documents est décrit ici.

## Intention

Développer et tester **à la main** ses programmes RPGLE à écran, dans VS Code, sans compiler sur IBM i :
la commande « Exécuter » ouvre un panneau 5250 ; on tape, on appuie sur Entrée ou F3, le programme
reprend et suit sa logique. Usage premier : le développeur, pendant qu'il écrit (décidé avec l'utilisateur).
Plus tard, des outils de test vendables réutiliseront le simulateur d'écran et la page du panneau :
d'où une page **indépendante de VS Code**.

## Objectifs

- Le simulateur et le protocole existants sont inchangés (sauf §4) : 5b ne fait que la plomberie
  (exécution hors du fil de VS Code, aller-retour des écrans) et la page du panneau.
- Tous les écrans 5a et sous-fichiers s'affichent et se saisissent : composition de formats (overlay),
  page de sous-fichier, `*MORE`/`+`, forme tronquée, message d'erreur ligne 24.
- Clavier fidèle à l'essentiel : saisie, Tab, Entrée, F1–F12, Maj+F1–F12 (F13–F24), PgUp/PgDn.
- DSPLY apparaît dans le canal « RPGLE Output » **au fil de l'eau**, pas à la fin.
- Arrêt propre : bouton/commande « Arrêter », fermeture du panneau pendant une attente, boucle infinie.

## Non-objectifs

- Enregistrer une session pour en faire un scénario de test (prévu plus tard ; rien ici ne doit l'empêcher :
  ce que le panneau renvoie est un `ScreenInput`, déjà le format du terminal scripté).
- Mode navigateur (serveur local + onglet) : seulement rendu possible par l'indépendance de la page.
- Couleurs et attributs DDS (`DSPATR`, `COLOR`), positionnement du curseur, mode insertion, field exit,
  fenêtres (`WINDOW`), import DDS.

## Anti-objectifs

- Un panneau qui contrôle ou interprète les saisies à la place du simulateur : il ne fait que limiter la
  longueur et filtrer les caractères des zones numériques ; le simulateur reste l'autorité (messages, touches refusées).
- Geler VS Code pendant l'attente d'une saisie. Laisser un worker actif après l'arrêt ou la fermeture.

## Approches

- **A. Worker thread + webview (retenue)** : l'interpréteur reste synchrone, dans un worker ; à chaque
  `input`, il poste l'écran puis bloque (`Atomics.wait`) jusqu'à la réponse. Aucune réécriture du moteur.
- B. Processus Node séparé (messages `stdio`) : même principe, plus lourd, sans gain pour l'usage.
- C. Interpréteur asynchrone (`await` par écran) : réécriture de tout le moteur d'exécution ; écartée.

## 1. Architecture

```
extension (hôte VS Code)            worker thread                         page du panneau (webview)
 rpgle.execute ──start(source,ctx)──▶ lex/parse/Interpreter
                                      options.screens = ScreenSimulator(PanelTerminal)
 canal de sortie ◀──{output,ligne}──  DSPLY (options.onOutput)
 panneau ◀──{show|input, screen}────  Terminal.show / Terminal.input
         ──réponse ScreenInput──▶ SharedArrayBuffer ──▶ réveille le worker
 {done | error}
```

- **Une seule voie d'exécution** : `rpgle.execute` passe toujours par le worker (le mode interactif est le mode
  normal, 5a). Le panneau ne s'ouvre qu'au premier écran : un programme sans fichier écran n'en ouvre pas.
- **Démarrage** : l'hôte envoie au worker `{ source, documentPath?, contextPath, rpgppopt }` ; le worker charge
  lui-même le contexte (`loadContextFromFolder`) et les programmes appelés (`folderProgramResolver`), car
  les fonctions ne traversent pas `postMessage`. Document non enregistré : pas de `/COPY`, comme aujourd'hui.
- **Terminal du worker (`PanelTerminal`)** : `show(screen)` poste `{type:'show', screen}` sans attendre ;
  `input(screen)` poste `{type:'input', screen}` puis `Atomics.wait` sur un état partagé. La réponse est un
  `ScreenInput` en JSON (UTF-8) dans un tampon partagé de taille fixe ; dépassement → erreur explicite.
  État « fermé » → le worker lève « écran fermé par l'utilisateur » (le programme se termine en erreur).
- **Sortie** : nouvelle option `InterpreterOptions.onOutput?(ligne)` appelée par `runtime.addOutput` ;
  l'hôte écrit chaque ligne dans le canal à l'arrivée. Aucun doublon avec le résultat final de `execute`.
- **Arrêt** : commande `rpgle.stop` (+ bouton du panneau) → `worker.terminate()` ; fermeture du panneau →
  état « fermé » puis terminate ; relancer pendant une exécution arrête l'ancienne. Message « Exécution arrêtée ».
- **Fin** : le panneau reste ouvert, dernier écran grisé, bandeau « Programme terminé » (ou l'erreur) ;
  une nouvelle exécution le réutilise.

## 2. Page du panneau

Fichiers dans `media/` (JS simple, pas de bundler), chargés par le webview avec une politique de sécurité stricte
(pas de script en ligne). Deux couches :
- **Cœur pur** (`panel-core`, testé sous Node sans DOM) : `Screen` → modèle de grille (cellules de texte,
  liste ordonnée des zones de saisie, lignes du sous-fichier avec leur rang) ; touche clavier → touche 5250 ;
  saisies → `ScreenInput` (`fields` et `lines`).
- **Couche DOM** (fine) : grille 24×80 en chasse fixe, vert sur noir ; zones `<input>` positionnées en colonnes
  (`ch`), `maxlength` = longueur, zones `numeric` filtrées (chiffres, signe, séparateur décimal) ; zones `O`
  non saisissables ; ligne 24 = `screen.message` en inversé ; rangée de boutons de secours (Entrée, F1–F24,
  PgUp, PgDn) car VS Code peut capter certaines touches de fonction dans un webview (**à vérifier**).
- Messages page ⇄ hôte (couche d'adaptation, seul code qui connaît VS Code) : `{show|input|status, …}` entrants,
  `{input: ScreenInput}` / `{stop}` sortants. Une autre couche (navigateur) pourrait la remplacer.
- **Tab / Maj+Tab** : zones de saisie dans l'ordre ligne puis colonne, lignes du sous-fichier comprises, avec
  retour au début (comportement 5250 exact à vérifier).
- **Sous-fichier** : seule une ligne où l'utilisateur a tapé est envoyée dans `lines` (rang + zones modifiées),
  comme le MDT 5250 ; les touches `PAGEDOWN`/`PAGEUP`/`drop` partent avec les saisies en cours.

## 3. Clavier

Entrée → `ENTER` ; F1–F12 → `F1`–`F12` ; Maj+F1–F12 → `F13`–`F24` ; PgUp/PgDn → `PAGEUP`/`PAGEDOWN`
(Page Up = rouleau arrière, comme 5a) ; Échap sans effet. Toute touche non déclarée par l'écran est refusée par
le simulateur (message en ligne 24, comme sur le poste), pas par la page.

## 4. Seul changement du simulateur

Quand le simulateur réaffiche un écran sans rendre la main (message d'erreur, pagination interne, touche `drop`),
les **saisies en attente** (zones du format lu, lignes du sous-fichier) doivent apparaître dans les valeurs de
`Screen` : sinon, avec un opérateur humain, la page « oublie » ce qu'il a tapé alors que le simulateur le
garde. Les tests existants (terminal scripté) vérifient des pages et des rangs, pas ces valeurs : ils restent verts.

## 5. Contraintes

CLAUDE.md : TDD, fichiers ≤ 400 lignes (y compris `media/`), messages en français, commits en français, une branche
(`feat/panneau-5b`). `src/screens/` et le protocole : ajouts seulement. Le worker et le tampon partagé sont
compilés avec `tsc` (`out/`) ; `media/` est livré dans le paquet (à vérifier dans `.vscodeignore`).

## 6. Tests

- Protocole worker ⇄ hôte : test Node avec un **vrai** `Worker` et un hôte simulé qui répond ; cas : écran + réponse,
  fermeture pendant l'attente, arrêt (`terminate`), tampon trop petit, DSPLY au fil de l'eau (ordre des lignes).
- Cœur de la page : tests Node (grille, ordre Tab, touches, `ScreenInput`/`lines`, filtre numérique).
- Couche DOM + webview : essai manuel guidé, plus un test de fumée Playwright séparé de `npm run check`
  (nouvelle dépendance de développement ; **à valider par l'utilisateur**).
- Simulateur §4 : tests ajoutés aux fichiers `test/ecrans-sous-fichiers-*.test.js`.

## Laissé au constructeur

Noms et découpage des fichiers, CSS, taille du tampon (≥ 64 Kio), format exact des messages hôte ⇄ page,
libellés du bandeau et des boutons, choix de `ViewColumn`.

## À vérifier à l'usage

Touches de fonction captées par VS Code dans un webview ; ordre de Tab de l'écran 5250 réel ; conservation des
saisies au réaffichage d'une erreur sur IBM i.
