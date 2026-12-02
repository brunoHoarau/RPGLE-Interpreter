# DCL-F QUALIFIED, TEMPLATE, LIKEFILE

- `QUALIFIED` : le format s'écrit `fichier.format` (WRITE/UPDATE, `LIKEREC(fichier.format)`), aucune zone globale, DS résultat obligatoire (comme un DCL-F local). Deux fichiers de même format cohabitent sans RENAME. Un format non qualifié est inconnu.
- `TEMPLATE` : modèle de LIKEFILE, implicitement qualifié, aucune entrée-sortie (refusée à l'exécution) ; sa description est celle de EXTDESC, sinon de son nom (jamais d'EXTFILE).
- `LIKEFILE(modele)` : hérite de KEYED, USAGE, RENAME, PREFIX et de la description du modèle ; implicitement qualifié ; **EXTFILE obligatoire** (fichier externe par défaut non vérifié, refusé sinon).
- Refusés : `QUALIFIED`/`TEMPLATE`/`LIKEFILE` sur un fichier écran ; LIKEFILE d'un fichier non TEMPLATE ou inconnu ; fichier LIKEFILE en paramètre de procédure (hors périmètre).

## À vérifier sur IBM i
Fichier externe par défaut d'un LIKEFILE sans EXTFILE ; TEMPLATE implique-t-il QUALIFIED ; héritage exact des mots-clés par LIKEFILE ; format non qualifié sur un fichier qualifié (message du compilateur).
