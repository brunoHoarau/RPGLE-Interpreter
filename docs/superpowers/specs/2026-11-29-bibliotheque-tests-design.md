# Bibliothèque de tests RPGLE (niveau fonctionnel) — conception

Prolonge la décision du 27/11 (outil de test RPGLE en bibliothèque JS), `2026-10-10-ecrans-design.md` (terminal scripté 5a)
et `2026-11-29-panneau-5b-design.md` (panneau 5250).

## Intention

Un développeur d'équipe mixte RPG/Node clone son projet : `QRPGLE/` (sources) et `JSTEST/` (tests).
Il écrit un programme RPGLE, lance « RPGLE : tester ce fichier » dans VS Code, et voit vert/rouge dans le
Test Explorer, sans IBM i. Si le programme affiche un écran, le scénario prévu dans le test le joue ;
le panneau 5250 ne s'ouvre que si le développeur demande à *voir*.

Cette partie est destinée à être **vendue** (décidé le 27/11) : elle doit être séparable du moteur et de l'extension.

## Objectifs

- Niveau **fonctionnel** : exécuter un programme entier avec tables de départ, bouchons de programmes, scénario d'écrans ;
  vérifier paramètres finaux, variables, état des tables, appels espionnés, sorties DSPLY, erreurs.
- Matchers fidèles à RPG : décimaux jamais en `number` JS (`toEqualRpg`), char comparé strictement (blancs de fin),
  erreurs IBM i par code d'état (`toThrowRpg('00102')`).
- Lancement par commande VS Code ; résultats dans le Test Explorer (Vitest).
- Mode headless par défaut (CI possible) ; mode « voir » = panneau 5b joué par le scénario.

## Non-objectifs (incréments suivants)

- Test d'une **procédure isolée** et bouchons de procédures (le moteur ne sait pas appeler une procédure sans lancer
  le programme principal) : second incrément.
- Enregistrement d'une session du panneau en scénario ; adaptateur RPGUnit ; couverture de code RPG ; licence et
  distribution commerciale (modèle open-core, CLA) : points ouverts, hors de cet incrément.

## Anti-objectifs

- Un lanceur de tests maison (`describe/it`, rapports) : on réutilise Vitest.
- Convertir un décimal RPG en `number` JS pour comparer : un test qui passe à tort est pire qu'un test absent.
- Qu'un test dépende de VS Code : le paquet marche en ligne de commande (`vitest run`) ; seule la commande de lancement est VS Code.

## Approches

- **A. Paquet npm séparé dans le même dépôt (`packages/rpgle-test`) — retenue.** Il consomme le moteur compilé
  (`out/`) et exporte `rpg.load()` + matchers Vitest. L'extension ne contient que la commande de lancement.
  Atout : partie vendable distincte (licence, versions) ; moteur inchangé. Coût : un `package.json` supplémentaire.
- **B. Intégré à l'extension (`src/testing/`)** : plus simple, mais inséparable du `.vsix` et de la licence ISC : écarté.
- **C. Lanceur maison** : contredit la décision du 27/11, perd Test Explorer/CI/watch : écarté.

## API visée (croquis, à affiner par le plan)

```js
import { rpg } from 'rpgle-test';
const pgm = rpg.load('QRPGLE/remise.rpgle', {
  tables:   { CLIENTS: [{ NUM: 1, TYPE: 'VIP' }] },
  programs: { CALCTAX: { returns: 20 } },                 // bouchon (format de context/programs.json)
  screens:  { SAISIE: [{ keys: 'ENTER', set: { QTE: 50 } }] }, // scénario (format 5a)
});
const r = await pgm.call({ MONTANT: 1200.50 });
expect(r.params.REMISE).toEqualRpg('120.05');
expect(pgm.calls('CALCTAX')).toHaveLength(1);
expect(pgm.table('CLIENTS')[0].SOLDE).toEqualRpg('0.00');
```

## Ce que le moteur doit gagner (constaté dans le code)

- Aujourd'hui seule la sortie texte de DSPLY est observable ; `runProgram` renvoie les paramètres finaux,
  `runtime.lookup(nom)` lit une variable. À ajouter : journal des appels de bouchons (avec paramètres),
  lecture publique de l'état des tables, valeurs typées (packed/zoned/char) exposées sans perte.
- Les bouchons (`programs.json`) et le terminal scripté d'écrans existent : le paquet les alimente depuis le test
  au lieu de fichiers JSON.

## Décisions de l'utilisateur

Lecture « commande VS Code » du lancement ; panneau seulement à la demande ; fonctionnel d'abord, procédure isolée ensuite ;
approche A. Convention `QRPGLE/` + `JSTEST/` (ses mots).

## Choix du rédacteur (à corriger si besoin)

- **Moteur modifiable** : l'incrément commence par de petites additions au moteur (journal des appels de bouchons,
  lecture publique des tables, valeurs typées), chacune avec ses tests dans `test/`. Pas de couche d'adaptation.
- **Séparable, sans publication** : `packages/rpgle-test` a son propre `package.json` (version, champ `license` à trancher
  plus tard), et dépend de `out/` du moteur par lien de workspace. Pas de publication npm ni de paquet moteur dans cet incrément.
- **Lancement** : la commande de l'extension lance `vitest run` sur le test associé ; l'extension Vitest officielle est un
  prérequis pour l'affichage dans le Test Explorer. Pas de `TestController` maison.
- **Valeurs** : en entrée, `number` ou chaîne acceptés (convertis au type du paramètre RPG) ; en sortie, `toEqualRpg` compare
  la valeur décimale exacte (échelle non significative : `'0'` = `'0.00'`) ; char strict, blancs de fin significatifs.
- **Désaccord scénario/programme = erreur** (écran inattendu, étape non consommée, bouchon sans retour, table inconnue),
  avec message clair, conformément à la règle « refuser explicitement ».
- **Mode « voir »** : dernière tâche de l'incrément, déclenchée par une seconde commande « tester (voir) » ;
  rejoue le scénario dans le panneau 5b avec une pause entre les étapes.

## Laissé au constructeur

Forme exacte de l'API ; nommage des matchers ; association fichier RPG ↔ fichier de test (convention de nom proposée :
`QRPGLE/x.rpgle` ↔ `JSTEST/x.test.js`) ; représentation JS des valeurs RPG pour `toEqualRpg` ; format de sortie
quand un test échoue ; mécanisme de « voir » (réutilisation du worker et de la page 5b).
