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

## Tester une procédure isolée

```js
const pgm = rpg.load('service.rpgle', { tables: { CLIENTS: clients }, programs: { CALCTAX: { set: { taxe: 7 } } } });

// Un appel, état neuf à chaque fois
const { value, params, output } = await pgm.proc('ajoute').call({ montant: 10 });

// Plusieurs appels sur un état partagé
const session = pgm.session();
await session.proc('ajoute').call({ montant: 10 });
await session.proc('ajoute').call({ montant: 5 });
expect(session.variable('total')).toEqualRpg('15');
session.close();
```

`pgm.proc('nom').call({ PARAM: valeur })` appelle une procédure sans exécuter le corps du programme. Sont initialisés : les déclarations (valeurs `inz` comprises), les fichiers ouverts avec les tables du test, puis `*INZSR` ; le corps du programme (le code hors procédure) n'est jamais exécuté. `call` renvoie `{ value, params, output }` : `value` est la valeur de retour (`undefined` sans `RETURNS`), `params` la valeur finale de chaque paramètre, `output` les DSPLY de l'appel. Les noms de procédure et de paramètre sont insensibles à la casse ; seuls les derniers paramètres `options(*nopass)` peuvent être omis, ils valent `undefined` dans `params` ; un paramètre requis omis est refusé.

**Isolation par défaut.** Chaque `proc().call` repart d'un état neuf : globales, tables (copie profonde du contexte du test) et écritures. `variable()`, `table()` et `calls()` lisent l'état du dernier `proc().call` (effacé au début de chaque appel, même s'il échoue).

**Session.** `pgm.session()` garde un seul état pour plusieurs appels : les globales et les lignes de table écrites par un appel sont vues par les suivants. Deux sessions d'un même programme sont indépendantes. Elle offre :

- `session.proc(nom).call(params)` : comme `pgm.proc`, `output` ne contient que les DSPLY de cet appel ;
- `session.output` : les DSPLY de tous les appels, cumulés ;
- `session.variable(nom)`, `session.table(nom)`, `session.calls(nom)` : l'état cumulé de la session ;
- `session.close()` : libère verrous et fichiers écran ; sans effet s'il est rappelé. Tout `proc().call` après `close` est refusé (`session fermée`). Pensez à l'appeler en fin de test (`finally` ou `afterEach`).

Une erreur levée pendant un appel de session (erreur RPG, paramètre inconnu, procédure inconnue) n'invalide pas la session : l'appel suivant est possible. L'état n'est pas annulé : les modifications faites avant l'erreur (globales, écritures) restent visibles.

Un module `ctl-opt nomain` se teste de la même façon. Limites : une procédure du même programme ne peut pas être bouchonnée (`programs` ne remplace que les appels `EXTPGM`) ; un paramètre structure de données est refusé ; `DCL-S ... STATIC` n'est pas supporté par le moteur, l'état conservé d'une session passe donc par les variables globales et les tables.

## Limites assumées

- Les décimaux sont comparés via le `number` du moteur (refus au-delà de 15 chiffres significatifs).
- Le DSPLY est lisible (`readableDsply` : décimaux en nombres, indicateurs `true`/`false`), pas la présentation IBM i.
- Le rejeu « voir » montre chaque écran tel qu'il était au moment de la saisie, avant l'application des `fields` du scénario.
- Le moteur est chargé par chemin relatif vers `out/`.
