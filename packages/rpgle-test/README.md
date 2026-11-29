# rpgle-test

Bibliothèque de tests pour programmes RPGLE, à utiliser avec Vitest. Elle exécute le programme avec l'interpréteur de l'extension (sans AS400) : paramètres, tables, bouchons de programmes appelés, scénarios d'écrans 5250.

## Installation dans un projet développeur

1. Dans le dépôt de l'extension : `npm run compile` (le paquet charge le moteur depuis `out/`, par chemin relatif ; il n'est donc pas encore publiable en tarball).
2. Dans le projet : `npm install vitest` puis `npm install <chemin du dépôt>/packages/rpgle-test` (lien local ; Node résout `__dirname` vers le chemin réel).
3. Dans la config Vitest, `setupFiles: ['rpgle-test/src/setup.js']` est obligatoire, sinon `toEqualRpg is not a function`.

## Convention

`QRPGLE/x.rpgle` est testé par `JSTEST/x.test.js`. Lancez Vitest depuis la racine du projet : les chemins se résolvent par rapport au répertoire courant.

## Dans VS Code

- « RPGLE: Tester ce fichier » lance les tests du fichier courant (les documents modifiés sont enregistrés avant). La commande n'affiche que le canal « RPGLE Tests » et un message : pour le Test Explorer, installez l'extension Vitest officielle.
- « RPGLE: Tester ce fichier (voir les écrans) » rejoue ensuite les écrans dans le panneau 5250.

## API

`rpg.load(fichier, options)` puis `await pgm.call({ PARAM: valeur })` renvoie `{ params, output }`. Un paramètre omis reçoit le défaut de son type (et n'est pas compté par `%PARMS`). Les paramètres DATE/TIME/TIMESTAMP acceptent une chaîne *ISO. `pgm.variable('nom')` lit une variable après le dernier `call`.

`await pgm.proc('nom').call({ PARAM: valeur })` appelle une procédure isolée, sans exécuter le corps du programme : déclarations, fichiers et `*INZSR` sont initialisés, puis la procédure est appelée. Renvoie `{ value, params, output }` (`value` : valeur de retour, `undefined` sans `RETURNS`). Chaque appel repart d'un état neuf (globales, tables, écritures). Un paramètre structure de données est refusé. `variable()`, `table()` et `calls()` lisent l'état du dernier `proc().call` (effacé au début de chaque appel, même s'il échoue).

## Limites assumées

- Les décimaux sont comparés via le `number` du moteur (refus au-delà de 15 chiffres significatifs).
- Le DSPLY est lisible (`readableDsply` : décimaux en nombres, indicateurs `true`/`false`), pas la présentation IBM i.
- Le rejeu « voir » montre chaque écran tel qu'il était au moment de la saisie, avant l'application des `fields` du scénario.
- Le moteur est chargé par chemin relatif vers `out/`.
