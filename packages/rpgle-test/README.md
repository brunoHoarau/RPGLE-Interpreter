# rpgle-test

Bibliothèque de tests pour programmes RPGLE, à utiliser avec Vitest. Elle exécute le programme avec l'interpréteur de l'extension (sans AS400) : paramètres, tables, bouchons de programmes appelés, scénarios d'écrans 5250.

## Installation dans un projet développeur

1. Dans le dépôt de l'extension : `npm run compile` (le paquet charge le moteur depuis `out/`, par chemin relatif ; il n'est donc pas encore publiable en tarball).
2. Dans le projet : `npm install vitest` puis `npm install <chemin du dépôt>/packages/rpgle-test` (lien local ; Node résout `__dirname` vers le chemin réel).
3. Dans la config Vitest, `setupFiles: ['rpgle-test/src/setup.js']` est obligatoire, sinon `toEqualRpg is not a function`.

## Convention

`QRPGLE/x.rpgle` est testé par `JSTEST/x.test.js`. Pour les commandes VS Code, le source peut être dans n'importe quel dossier : le test est cherché dans `../JSTEST/x.test.js`, puis `JSTEST/x.test.js`, puis `x.test.js` à côté du source (Vitest est alors lancé depuis le dossier du test). Lancez Vitest depuis la racine du projet : les chemins se résolvent par rapport au répertoire courant.

## Dans VS Code

- « RPGLE: Tester ce fichier » lance les tests du fichier courant (les documents modifiés sont enregistrés avant). La commande n'affiche que le canal « RPGLE Tests » et un message : pour le Test Explorer, installez l'extension Vitest officielle.
- « RPGLE: Tester ce fichier (voir les écrans) » rejoue ensuite les écrans dans le panneau 5250.

## API

`rpg.load(fichier, options)` puis `await pgm.call({ PARAM: valeur })` renvoie `{ params, output }`. Un paramètre omis reçoit le défaut de son type (et n'est pas compté par `%PARMS`). Les paramètres DATE/TIME/TIMESTAMP acceptent une chaîne *ISO. `pgm.variable('nom')` lit une variable après le dernier `call`. L'option `clock: () => Date` fige l'horloge du programme et des zones système DATE/TIME des écrans.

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

Un module `ctl-opt nomain` se teste de la même façon. Limites : un paramètre structure de données est refusé ; `DCL-S ... STATIC` n'est pas supporté par le moteur, l'état conservé d'une session passe donc par les variables globales et les tables.

### Bouchonner une procédure du même programme

`programs` ne remplace que les appels `EXTPGM` ; pour une procédure du même source, utilisez `procedures` : une fonction qui remplace le corps de la procédure, uniquement pour ce test.

```js
const pgm = rpg.load('facture.rpgle', {
  procedures: {
    taxe: ({ BASE }) => BASE / 2,                 // reçoit { NOM_DU_PARAMÈTRE: valeur }, renvoie la valeur de retour
    majore: params => { params.TOTAL = 1000; },   // modifie un paramètre passé par référence
  },
});
await pgm.proc('facture').call({ ht: 100 });
expect(pgm.calls('taxe')).toEqual([{ BASE: 100 }]);   // appels reçus, dans l'ordre
```

Le bouchon ne reçoit que les paramètres passés (un `*NOPASS` omis est absent). Il doit renvoyer une valeur si la procédure en renvoie une, et rien sinon. Un paramètre `CONST` ou `VALUE` modifié n'a aucun effet chez l'appelant. Refusés : un nom qui n'est pas une procédure du programme, un paramètre structure de données ou fichier. Dans une session, les appels du bouchon s'accumulent.

## Écrans DDS

Un fichier écran peut être décrit directement par son source DDS : placez `liste.dspf` (le nom du fichier donne celui du fichier écran, ici `LISTE`) dans le dossier de contexte (`context: dossier`), à côté de `tables.json`. Les types des zones `REFFLD` sont lus dans les colonnes de `tables.json` (`CHAR`, `VARCHAR`, `DECIMAL`, `NUMERIC`, `SMALLINT`, `INT`, `BIGINT`) ; une zone dont la table ou la colonne est absente est refusée avec le chemin du fichier et le numéro de ligne. Si `displays.json` définit déjà le même fichier, il l'emporte (avertissement affiché par `console.warn`). Le fichier est converti vers le même modèle que `displays.json` : le test se comporte exactement comme avec un `displays.json` équivalent.

**Pris en charge.** Niveau fichier : `DSPSIZ`, `INDARA`, `REF`, `CAnn`/`CFnn`. Niveau format : `OVERLAY`, `ASSUME`, `USRRSTDSP`, `WINDOW`, `WDWTITLE`, `WDWBORDER`, `SFL`, `SFLCTL`, `SFLSIZ`, `SFLPAG`, `SFLDSP`, `SFLDSPCTL`, `SFLCLR`, `SFLEND`, `SFLCSRRRN`. Zones : `REFFLD`, `CHECK`, `VALUES`, `DSPATR`, `COLOR`, zones système `DATE` (avec `EDTCDE(Y)`) et `TIME`. Les constantes sur plusieurs lignes (continuation `-`) sont jointes. La zone des mots-clés s'étend jusqu'à la fin de la ligne : un texte en colonnes 81 et suivantes est lu comme mots-clés. `SFLDSP`, `SFLDSPCTL`, `SFLCLR`, `SFLEND`, `DSPATR` et `COLOR` peuvent être conditionnés par indicateur.

**Refus explicites.** Tout autre mot-clé, tout mot-clé conditionné qui ne peut pas l'être, un `REFFLD` sans type connu, un `EDTCDE` autre que `Y`, un `WINDOW` mal formé ou un sous-fichier sans `SFLSIZ`/`SFLPAG` arrête l'import avec un message en français indiquant le fichier, le format et la ligne : rien n'est ignoré en silence ni approximé.

**Attributs cosmétiques.** `DSPATR(HI RI UL BL CS PC ND)`, `COLOR`, `WDWBORDER` et le titre de fenêtre sont conservés dans le modèle (visibles dans `pgm.shown`) mais n'ont aucun effet sur l'exécution du test. `DSPATR(PR)` (zone protégée) et `DSPATR(MDT)` (READC renvoie l'enregistrement) changent le comportement : ils sont refusés, comme toute valeur inconnue. `CHECK(LC)` (saisie en minuscules conservée) et `VALUES` ont un effet : une saisie hors des valeurs permises est refusée (« saisie refusée par l'écran »).

**Points à vérifier sur IBM i.** Plusieurs choix sont des hypothèses, listées dans la section « Points à vérifier sur IBM i » de `docs/superpowers/specs/2026-11-30-import-dds-fenetres-design.md` ; en particulier les coordonnées de fenêtre (bordure, origine) sont provisoires.

**Horloge.** `DATE` et `TIME` lisent l'horloge du test : `rpg.load(file, { context, clock: () => new Date(2026, 2, 4, 14, 5, 9) })` les fige (`*DATE` vaut alors `040326` sans `EDTCDE` et `04/03/26` avec `EDTCDE(Y)` ; format de date du job supposé *DMY, à vérifier IBM i).

**PSDS.** Une `dcl-ds nom psds` (`*PROC`, `*STATUS`, `*ROUTINE`, `*PARMS`, `POS(244)` nom du job, `POS(254)` utilisateur…) reçoit le contexte de l'option `jobContext: { jobName, jobUser, currentUser, jobNumber, programLibrary, programName, sourceFile, sourceLibrary, sourceMember }` (sinon variables d'environnement `IBMI_JOB_NAME`, `IBMI_JOB_USER`, `IBMI_JOB_NUMBER`, `IBMI_PGM_LIB`, sinon valeurs par défaut) ; `*PROC` vaut le nom du fichier du programme.

**COMMIT / ROLBK.** Le contrôle d'engagement est actif implicitement : un fichier déclaré `COMMIT` (ou `COMMIT(indicateur)`, lu à l'OPEN) et le SQL embarqué participent à la transaction ; `ROLBK` et `exec sql rollback` restaurent les tables (visible avec `pgm.table()`), `COMMIT` les valide, une fin anormale annule, une fin normale valide. L'option `commitmentControl: false` simule l'absence d'engagement (COMMIT/ROLBK en erreur 00802, OPEN d'un fichier COMMIT en erreur 01217 ; statuts à vérifier IBM i). Limite : sur IBM i `ROLBK` ramène aussi la position de chaque fichier à celle du dernier COMMIT ; ici la position est inchangée.

**Fenêtres.** Un format `WINDOW` est affiché au-dessus de l'écran courant. Dans `pgm.shown`, son entrée porte `window` (`{ row, col, height, width, title }`), ses zones et constantes en coordonnées d'écran (position relative à la fenêtre + origine de la fenêtre), et `underlying`, l'écran qui reste dessous (récursif si plusieurs fenêtres sont empilées). Une saisie de scénario ne peut viser que les zones de la fenêtre ; viser une zone de l'écran dessous est refusé. Une fenêtre peut porter son propre sous-fichier (`SFLCTL` avec `WINDOW`) ; le format `ASSUME` (souvent nommé `BLANKFMT`) ne change rien à l'écran affiché. **Panneau 5250 :** la commande « voir les écrans » rejoue une fenêtre dans le panneau (cadre, titre, écran dessous figé).

**Écrire le scénario.** Une étape par lecture de l'écran (`EXFMT`, `READ`), dans l'ordre, par nom de format ; `key` vaut `ENTER` par défaut (`F3`, `PAGEDOWN`…), `fields` fixe des zones, `lines: [{ where, fields }]` saisit des lignes du sous-fichier désignées par leur contenu :

```js
const pgm = rpg.load('liste.rpgle', { context: 'ctx', clock, screens: [
  { format: 'CTLCLI', lines: [{ where: { CLIID: 'C002' }, fields: { OPT: '4' } }] }, // option 4 sur C002
  { format: 'POPUP', fields: { CONF: 'O' } },                                         // fenêtre de confirmation
  { format: 'CTLCLI', key: 'F3' },
] });
await pgm.call();
```

Une zone sortie seule (`O`) d'un sous-fichier n'est pas relue par `READC`/`CHAIN` (comme sur IBM i) : conservez la clé dans une zone cachée (`H`) du sous-fichier. Voir `test/dds.test.js` et `test/fixtures/ddsctx/`. Le script `node scripts/check-dds.js [dossier]` (défaut `local/dds`) importe chaque `*.dspf` d'un dossier avec son `tables.json` et affiche le nombre de formats ou l'erreur, n'affiche jamais le source ; les messages d'erreur de l'import peuvent toutefois citer des noms de zones ou des arguments de mots-clés du fichier : relire la sortie avant de la coller ailleurs.

## Limites assumées

- Les décimaux sont comparés via le `number` du moteur (refus au-delà de 15 chiffres significatifs).
- Le DSPLY est lisible (`readableDsply` : décimaux en nombres, indicateurs `true`/`false`), pas la présentation IBM i.
- Le rejeu « voir » montre chaque écran tel qu'il était au moment de la saisie, avant l'application des `fields` du scénario.
- Le moteur est chargé par chemin relatif vers `out/`.
