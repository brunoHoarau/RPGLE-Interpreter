# Test d'une procédure isolée — conception (court)

Prolonge `2026-11-29-bibliotheque-tests-design.md` (non-objectif « procédure isolée » du premier incrément).

## Intention

Tester `CALCREMISE` (procédure de service) seule : `pgm.proc('CALCREMISE').call(args)` exécute la procédure sans lancer le
corps du programme. Les globales sont initialisées comme au démarrage du programme (déclarations, valeurs `inz`, fichiers
ouverts avec les tables du test, `*INZSR`). Public : équipes mixtes RPG/Node, code IBM i écrit en procédures de service.

## Objectifs

- Même fidélité qu'un appel interne : paramètres par valeur, `const`, par référence (rendus modifiés), valeur de retour.
- `call()` d'une procédure reconstruit tout l'état (isolation, comme `pgm.call()`). `pgm.session()` garde le même état entre
  plusieurs appels (globales et `static` conservées ; le mot-clé STATIC de DCL-S n'est pas supporté par le moteur) ; il expose `proc()`, `variable()`, `calls()`, `table()`.
- Les mêmes matchers (`toEqualRpg`, `toThrowRpg`), les mêmes erreurs strictes (procédure inconnue, nombre d'arguments).

## Non-objectifs

- Modules `NOMAIN` / `ctl-opt nomain` : supportés ; se testent de la même façon (`ctl-opt nomain` + procédures).
- Bouchon d'une procédure définie dans le même programme (seuls les prototypes externes, `EXTPROC`, ont des bouchons, comme aujourd'hui).
- Paramètres structure de données (déjà refusés au niveau programme : même refus, message explicite).

## Anti-objectifs

- Un second chemin d'initialisation qui pourrait diverger du démarrage réel du programme.
- Construire un faux corps de programme avec des arguments littéraux (ne permet ni référence ni DS).

## Approches

- **A (retenue)** : découper `runProgram` en `initProgram` (déclarations, fichiers, procédures, `*INZSR`) et exécution du corps ;
  nouvelle entrée `Interpreter.callProc(ast, name, args)` = `initProgram` + appel de la procédure avec des valeurs déjà évaluées.
  Session = réutiliser l'état d'interpréteur. Un seul chemin d'initialisation ; refactoring du cœur du moteur couvert par les tests existants.
- **B (écartée)** : AST synthétique `résultat = PROC(littéraux)` exécuté par `runProgram` : pas de référence ni de DS, état de session sans support naturel.

## Décisions de l'utilisateur

Globales initialisées comme au démarrage du programme ; état reconstruit à chaque `call` par défaut, `pgm.session()` en option ; approche A.

## Choix du rédacteur (à corriger si besoin)

- `*INZSR` est exécuté à l'initialisation (il fait partie du démarrage) ; `*INLR`/fin de programme et le corps ne le sont pas.
- Sans `session()`, chaque `proc().call()` refait l'initialisation complète : deux appels successifs partent du même état.
- Procédure inconnue ou paramètres en trop/en moins : erreur française précise, jamais de valeur par défaut silencieuse
  pour un paramètre requis. Seuls les derniers paramètres `options(*nopass)` peuvent être omis ; ils reviennent
  `undefined` dans `params` (un paramètre requis omis au milieu est refusé).
- `Session.close()` ne refuse que `proc().call` (`session fermée`) ; `variable`, `table`, `calls` et `output` restent lisibles après la fermeture.

## Laissé au constructeur

Découpage exact de `runProgram`, forme de la valeur de retour (`{ value, params }`), sérialisation des paramètres
(`pgm.call()` : number/chaîne convertis au type), interface de `session()` (objet distinct ou mode du même `Program`).
