# Vérification manuelle dans VS Code (F5) — checklist

Cette vérification n'a jamais été faite à la main (les couleurs et attributs ont été ajoutés ensuite : sections 2 et 5) : les tests automatiques (`npm run check`, `npm run test:panneau`) ne lancent pas VS Code. Durée : environ 20 minutes. Cocher au fur et à mesure ; noter toute différence avec « Attendu » dans la dernière section.

## 0. Préparation

- [ ] Fenêtre VS Code n°1, dossier `vscode-rpgle-interpreter` : `npm run compile`.
- [ ] Barre « Exécuter et déboguer » (Ctrl+Maj+D) > « Lancer l'extension » > F5. Une 2e fenêtre « [Hôte de développement d'extensions] » s'ouvre : **tout le reste se fait dans cette 2e fenêtre**.
- [ ] Dans la 2e fenêtre : Fichier > Ouvrir le dossier > le dossier du projet lui-même (son `context/` contient `displays.json`, `tables.json`).
- [ ] Ouvrir `fichiers_test/tst_dsply.rpgle` : la barre d'état en bas à droite affiche « RPGLE ».

## 1. Programme sans écran (pas de panneau)

- [ ] Sur `tst_dsply.rpgle` : Ctrl+Maj+R (ou « RPGLE: Exécuter le code »).
- [ ] **Attendu :** aucun panneau 5250 ; les lignes DSPLY apparaissent dans la sortie (Ctrl+Maj+U, liste « RPGLE »).
- [ ] Mettre une erreur volontaire (variable inconnue), relancer : **Attendu :** message d'erreur clair dans la sortie, pas de plantage.

## 2. Écran simple (`ecran_commande.rpgle`)

- [ ] Ouvrir `fichiers_test/ecran_commande.rpgle`, Ctrl+Maj+R.
- [ ] **Attendu :** un panneau s'ouvre à côté (noir, vert par défaut, 24 lignes), titre « SAISIE DE COMMANDE » en haut **en bleu**, « F3=Quitter  F5=Reafficher » en ligne 23 **en turquoise, vidéo inverse** (fond turquoise, texte noir), zone `CODE` **jaune soulignée**, avec les étiquettes « Code article » (ligne 5), « Libelle » (ligne 6, zone en sortie seule, non saisissable) et « Quantite » (ligne 7). Comparer avec ton terminal 5250 : le bleu, le jaune et le turquoise doivent y ressembler (palette mesurée sur tes captures).
- [ ] Code inconnu : « Code article inconnu » apparaît **en rouge**.
- [ ] Le curseur est dans la zone `CODE`. Tab passe à `QTE` (`LIBELLE` n'est pas saisissable), Maj+Tab revient.
- [ ] Taper `a100` dans `CODE` : **Attendu :** converti en majuscules `A100`.
- [ ] Dans `QTE`, taper `1a2` : **Attendu :** seuls les chiffres sont gardés (`12`).
- [ ] Entrée : **Attendu :** `LIBELLE` affiche `Vis inox`, une ligne DSPLY `Commande A100 : Vis inox x 12` apparaît **au fil de l'eau** (dans la sortie, sans attendre la fin).
- [ ] Taper un code inconnu (`ZZZ`), Entrée : **Attendu :** « Code article inconnu » en ligne 22, `LIBELLE` (ligne 6) vidé ; `CODE` garde `ZZZ` (le programme ne le vide pas).
- [ ] F5 : écran réaffiché vide. F3 : le programme se termine, le panneau indique « terminé ».

## 3. Touches captées par VS Code

**But :** vérifier que les touches de fonction vont au programme et que VS Code ne les intercepte pas (palette de commandes, « Sélectionner le débogueur », aller à la définition…).

**Préparation :** relancer `ecran_commande.rpgle` (Ctrl+Maj+R), cliquer dans la zone `CODE` du panneau pour lui donner le focus. Sur cet écran, seules F3 et F5 sont déclarées ; toute autre touche de fonction est refusée par l'écran.

Pour chaque touche ci-dessous, la presser avec le focus dans le panneau, puis cocher si **les deux** conditions sont vraies : (a) le résultat décrit apparaît ; (b) **aucune** barre ou liste de VS Code ne s'ouvre (palette, sélecteur de débogueur, etc.). Sinon, noter la touche et ce qui s'est ouvert.

Touches refusées (le programme ne bouge pas, le panneau reste en attente) :
- [ ] **F1** : « non autorisée » en ligne 24 du panneau, la palette de commandes ne s'ouvre pas.
- [ ] **F12** : « non autorisée » en ligne 24, pas d'« aller à la définition ».
- [ ] **Maj+F1** (envoie F13) : « non autorisée » en ligne 24.
- [ ] **Page suiv.** puis **Page préc.** : « non autorisée » en ligne 24 (aucun sous-fichier sur cet écran).

Touches acceptées :
- [ ] **Entrée** avec `CODE` vide : l'écran est validé, « Code article inconnu » apparaît en rouge (le programme a lu l'écran).
- [ ] **F5** : l'écran est réaffiché vide, **sans** que « Sélectionner le débogueur » s'ouvre.
- [ ] **F3** (en dernier) : le programme se termine, le panneau indique « terminé ».

Contexte : lors d'un premier essai, VS Code transmettait aussi F5 à ses raccourcis. L'extension neutralise maintenant F1 à F12 et Maj+F1 à Maj+F12 tant que le panneau a le focus (raccourcis vers `rpgle.panelKey`, sans effet). Si une barre de VS Code s'ouvre encore, noter la touche. Relancer F5 après `npm run compile` avant de tester.

## 4. Arrêt et reprise

- [ ] Relancer `ecran_commande.rpgle`, fermer le panneau pendant l'attente : **Attendu :** l'exécution s'arrête, pas de processus bloqué.
- [ ] Relancer, puis « RPGLE: Arrêter l'exécution » (ou le bouton Arrêter du panneau) : **Attendu :** le panneau passe à « arrêté ».
- [ ] Relancer deux fois de suite : **Attendu :** pas de panneau en double, pas d'erreur « déjà en cours » une fois la 1re terminée.

## 5. Fenêtre 5250 (`local/demo-fenetre`, dossier ignoré par git)

- [ ] Dans la 2e fenêtre : ouvrir le dossier `local\demo-fenetre` (le contexte est toujours `<dossier ouvert>\context`), ouvrir `demo_fenetre.rpgle`, Ctrl+Maj+R. Suivre `LISEZMOI.md` du dossier.
- [ ] Saisir `C00001`, Entrée : **Attendu :** une fenêtre « CONFIRMATION » s'affiche **par-dessus** l'écran, l'écran du dessous est atténué.
- [ ] Dans la fenêtre : `O` puis Entrée valide ; F12 annule.
- [ ] **Attendu :** bordure et titre de la fenêtre lisibles, saisie uniquement possible dans la fenêtre, **bordure de la couleur du `WDWBORDER`**, et l'écran du dessous **à pleine intensité** (non atténué, comme sur ton émulateur).

## 6. Tests depuis VS Code (`rpgle.test` et `rpgle.testSee`)

Ne pas lancer ces programmes avec Ctrl+Maj+R (leurs écrans sont décrits dans le test, pas dans `context/`) : utiliser la palette de commandes (Ctrl+Maj+P), fichier `.rpgle` ouvert. Prérequis : un projet de test selon `packages/rpgle-test/README.md` (`QRPGLE/x.rpgle` testé par `JSTEST/x.test.js`, `npm install vitest` puis le paquet en lien local).

- [ ] Ouvrir `QRPGLE/x.rpgle` > « RPGLE: Tester ce fichier » : **Attendu :** résultats Vitest dans le canal « RPGLE Tests ».
- [ ] Avec un test qui utilise `screens: [...]` : « RPGLE: Tester ce fichier (voir les écrans) » : **Attendu :** le panneau 5250 s'ouvre avec le titre « ESSAI DE SAISIE » et l'étiquette « Code » ; une notification en bas à droite propose **Suivant** / **Arrêter** (cliquer Suivant pour passer à l'écran suivant : tant qu'on ne clique pas, rien ne bouge). À la fin message de fin et plus de fichier temporaire de trace (`rpgle-trace-*` dans le dossier temporaire).
- [ ] Lancer deux fois de suite rapidement : **Attendu :** « Des tests sont déjà en cours ».

## 7. À noter (écarts constatés)

| Section | Ce qui diffère de « Attendu » | Capture / texte d'erreur |
|---|---|---|
| | | |

Quand c'est fini : donne-moi la liste des écarts (et les captures éventuelles) ; je corrige les points qui relèvent du code et je note ceux qui relèvent de VS Code.
