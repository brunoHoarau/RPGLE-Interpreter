# DCL-F QUALIFIED, TEMPLATE, LIKEFILE

Règles confirmées par le document de l'utilisateur (ILE RPG Reference, règles LIKEFILE).

- `QUALIFIED` : le format s'écrit `fichier.format` (WRITE/UPDATE, `LIKEREC(fichier.format)`), aucune zone globale, DS résultat obligatoire (comme un DCL-F local). Deux fichiers de même format cohabitent sans RENAME.
  Format non qualifié sur un fichier qualifié : `RNF7030` ; notation qualifiée sur un fichier non qualifié : `RNF7591`.
- `TEMPLATE` : modèle de LIKEFILE, **n'implique pas QUALIFIED** ; aucune entrée-sortie (refusée à l'exécution) ni zone globale ; description = EXTDESC, sinon son nom (jamais EXTFILE).
- `LIKEFILE(modele)` : implicitement qualifié (QUALIFIED explicite refusé) ; **imposés par le modèle, non redéfinissables** (refusés sur l'enfant) : USAGE, KEYED, RENAME, PREFIX, EXTDESC ; EXTFILE propre, sinon **le fichier du nom de l'enfant** (jamais celui du modèle) ; INFDS, INDDS, USROPN, TEMPLATE propres à l'enfant.
- Refusés : `QUALIFIED`/`TEMPLATE`/`LIKEFILE` sur un fichier écran ; LIKEFILE d'un fichier non TEMPLATE ou inconnu ; fichier LIKEFILE en paramètre de procédure (hors périmètre).

## Non géré
EXTMBR (membres), KEYLOC, BLOCK, fichiers décrits par programme, PRINTER/SPECIAL.
