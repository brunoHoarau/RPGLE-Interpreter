# COMMIT / ROLBK (contrôle d'engagement) — incrément 1

Source : document « Contrôle d'engagement, COMMIT et ROLBK » fourni par l'utilisateur (généré : **à vérifier IBM i**). Décision utilisateur : engagement actif implicitement (équivalent `STRCMTCTL LCKLVL(*CHG) CMTSCOPE(*ACTGRPDFN)`), désactivable par option pour tester les erreurs.

## Modèle

- **Participation** : un fichier natif déclaré avec `COMMIT` (ou `COMMIT(indicateur)` : participe seulement si l'indicateur est *ON au moment de l'OPEN) participe à la transaction. Sans `COMMIT`, ses écritures sont immédiates et non annulables.
- **SQL** : les instructions SQL embarquées participent à la transaction (niveau d'engagement par défaut *CHG de CRTSQLRPGI — **hypothèse à vérifier IBM i**, le document ne traite que les fichiers natifs). `COMMIT` / `ROLLBACK` SQL (`exec sql commit;` / `exec sql rollback;`) valident / annulent la même transaction que les opcodes.
- **Journal** : à la première modification d'une table sous engagement dans la transaction, copie de ses lignes (`data` et `members`) ; `ROLBK` restaure ces copies en place (même tableau, `revision` incrémenté, `deletedRows` conservé) puis vide le journal ; `COMMIT` vide le journal. Le programme voit ses propres écritures non validées.
- **Fin du programme** : normale = validation implicite (rien à faire) ; fin anormale (erreur non gérée) = `ROLBK` implicite des tables sous engagement.
- `CLOSE` ne valide ni n'annule.

## Syntaxe

- `COMMIT;` `COMMIT(E);` `COMMIT 'id';` (identifiant de frontière : chaîne ou variable, évalué, sans effet). `ROLBK;` `ROLBK(E);` (aucun opérande). Extenders `M`/`R` refusés (sans sens ici) ; `(E)` met le statut dans `%STATUS`/`%ERROR`.
- `dcl-f ... commit;` et `commit(indicateur)` (indicateur = `*INxx` ou variable indicateur) ; refusé sur un fichier écran ou sans `USAGE` modifiant (`*OUTPUT/*UPDATE/*DELETE`).
- Option `commitmentControl: false` (options de l'interpréteur et de `rpg.load`) : `COMMIT`/`ROLBK` lèvent l'erreur de contrôle d'engagement inactif (statut 08010 d'après le document ; **non vérifié**), l'OPEN d'un fichier `COMMIT` échoue (01217).

## Refusés (explicitement)

`COMMIT` sur LIKEFILE hérité non défini, `SAVEPOINT`, `ROLLBACK TO SAVEPOINT`, `SET TRANSACTION`/`COMMIT HOLD`, isolation (`WITH NC/UR/CS/RS/RR`) sur SQL, repositionnement des curseurs de fichier après `ROLBK` (le document dit que la position est ramenée ; **non implémenté** : position inchangée, noté à vérifier), portée `*JOB` multi-programmes.

## À vérifier IBM i

Statuts 01216/01217/08010 ; SQL participe sans STRCMTCTL ; position des fichiers après ROLBK ; rollback implicite en fin anormale ; verrous.

## Tests (`test/commit-*.test.js`)

COMMIT sans effet visible ; ROLBK restaure UPDATE/WRITE/DELETE natifs sous COMMIT ; fichier sans COMMIT non annulé ; `COMMIT(ind)` ON/OFF à l'OPEN ; SQL INSERT/UPDATE/DELETE annulés ; COMMIT puis ROLBK = annule seulement après le COMMIT ; `commitmentControl:false` ; fin anormale ; paquet de test (`pgm.table()` après ROLBK).
