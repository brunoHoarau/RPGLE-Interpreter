# Fichiers décrits par programme, incrément 2 (physique lu à plat) — plan

> **Pour l'exécutant :** superpowers:executing-plans. TDD : test rouge, code, vert. Contrôle final `npm run --silent check`.

**Objectif :** `dcl-f f disk(n) [extfile('BIB/T')] keyed(*char:k) keyloc(p)` sur une table typée de `tables.json` ; sous-zones DATE/TIME/TIMESTAMP dans la DS.
**Architecture :** comme l'incrément 1 (voir spec, section « Incrément 2 ») ; la table typée garde ses colonnes : l'enregistrement est encodé depuis la ligne (lecture) et décodé vers les colonnes (écriture) ; clés virtuelles calculées sur l'enregistrement encodé.
**Spec :** `docs/superpowers/specs/2026-12-03-fichiers-decrits-par-programme-design.md` ; code existant : `src/interpreter/files/program-described.ts`, `program-io.ts`, `src/files/record-codec.ts`.

## Contraintes globales
Mêmes que l'incrément 1 : fichiers ≤ 400 lignes, messages en français, refus explicite (`unsupported`/`NotSupportedError`), commits en français avec `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`, branche `feat/fichiers-physique`.

## Revue ciblée
Somme des tailles ≠ n ; colonne DATE/VARCHAR refusée avec son nom ; WRITE avec packed invalide ; UPDATE qui change une colonne clé ; EXTFILE vers une table absente ; deux déclarations DISK(n) sur la même table ; ligne du schema vide (colonnes AUTO).

### Tâche 1 : EXTFILE avec DISK(n)
**Fichiers :** `src/parser/files.ts` (`checkProgramDescribed` : retirer `extfile` de la liste des combinaisons refusées ; `extfile(*extdesc)` refusé avec DISK(n)), `src/interpreter/files/program-described.ts` (nom de table = `node.extfile ?? name`) ; test `test/files-programme-declaration.test.js`, `test/files-programme-physique.test.js`.
- [ ] Tests : `parse('dcl-f f disk(40) extfile(\'MABIB/T\');')` accepté (nœud `extfile: 'T'`) ; `extfile(*extdesc)` et `extfile(v)` refusés avec DISK(n) ; à l'exécution `dcl-f fic disk(8) extfile('MABIB/F');` lit la table F (nom du fichier ≠ nom de table) ; table absente → « Fichier T absent de context/tables.json ».
- [ ] Implémenter, committer.

### Tâche 2 : table typée lue à plat
**Fichiers :** `src/interpreter/files/program-described.ts` (mode typé quand `table.recordLength === undefined`), `src/interpreter/state.ts` (`FileState.record.columns?: { name: string; type: DataTypeNode; offset: number; size: number }[]`), `src/interpreter/files/program-io.ts` (lecture : octets = `encodeRow` ; écriture : `decodeRow`), `src/interpreter/files/operations.ts`, `changes.ts` (passer par ces deux fonctions) ; test `test/files-programme-physique.test.js`.
**Interfaces :** `encodeRow(columns, row): string` et `decodeRow(columns, bytes): { [column: string]: any }` (char : blancs de fin retirés) dans `program-io.ts` ; les colonnes viennent de `tableFields(table, name)` (`layout.ts`) ; tailles par `byteSize` du codec.
- [ ] Tests (table `CLIENT` : `ID packed(5:0)`, `NOM char(10)`, `NB int(10)`, soit 3+10+4 = 17 octets) : `disk(17)` lit la ligne `{ ID: 12, NOM: 'Dupont', NB: 258 }` dans une DS (`id packed(5:0) pos(1)`, `nom char(10) pos(4)`, `nb int(10) pos(14)`) ; `disk(18)` → « longueur d'enregistrement 18 déclarée, 17 calculée (ID 3 + NOM 10 + NB 4) » ; colonne `DATE` → « colonne X de type DATE : tampon DB2 non simulé » (idem VARCHAR, float, ind) ; `write` ajoute une ligne typée dans `ctx.tables.CLIENT.data` (`{ ID: 13, NOM: 'Neuf', NB: 1 }` : nombres et texte sans blancs de fin) ; `update` après `chain` modifie la ligne en place ; le SQL (`exec sql select nom into :n from client where id = 13`) voit la ligne écrite ; clé `keyed(*char:3) keyloc(1)` sur la colonne packed encodée : `chain` par variable `packed(5:0)` ; packed illisible dans la DS à l'écriture → erreur « Octets packed invalide ».
- [ ] Implémenter, committer.

### Tâche 3 : DATE, TIME, TIMESTAMP dans la DS (fichier plat)
**Fichiers :** `src/files/record-codec.ts` (`byteSize`, `encodeField`, `decodeField`) ; test `test/files-programme-codec.test.js`, `test/files-programme-lecture.test.js`.
**Règles :** `date` (format absent ou `*ISO`/`*JIS`) 10 car. `AAAA-MM-JJ` ; `time` (format absent ou `*ISO`) 8 car. `hh.mm.ss` ; `timestamp` 26 car. ; valeurs = `RpgDate`/`RpgTime`/`RpgTimestamp` (`src/datetime.ts` : `parseIso`) ; autres formats (`*EUR`, `*USA`, `*YMD`, `*MDY`, `*DMY`, `*JUL`, `*LONGJUL`, `*HMS`) → « format X non supporté dans un fichier décrit par programme » ; texte non valide → erreur de donnée.
- [ ] Tests : décoder `'2026-12-03'` donne une date dont `String()` vaut `2026-12-03`, encoder la renvoie ; time `'09.57.00'` ; timestamp `'2026-12-03-09.57.00.000000'` ; `date(*eur)` refusé ; `'2026-13-40'` refusé ; DS du fichier plat de l'incrément 1 avec `datemaj date(*iso) pos(31)` : `chain` puis `dsply %char(enreg.datemaj)` affiche `2026-12-03`, `write` d'une date `%date('2026-01-02':*iso)` relit la même chaîne.
- [ ] Implémenter, committer.

### Tâche 4 : documentation et contrôle final
- [ ] `readme.md` (fichier tracké en minuscules), paragraphe « Fichier décrit par programme » : table typée lue à plat (types permis, somme des tailles), `extfile`, DATE/TIME/TIMESTAMP en texte ISO, refus de DATE/TIME/VARCHAR en colonne.
- [ ] `npm run --silent check` vert ; `git add readme.md src test docs` (pas `.vscode/launch.json` ni `scripts/demo-sous-fichier.js`) ; commit ; fusion et poussée seulement sur demande.

## À vérifier IBM i
Tampon réel d'un champ DATE/TIME/VARCHAR d'un PF lu à plat ; format de date du fichier (DATFMT) ; signe positif écrit (F) d'un packed écrit en base ; zoned négatif.
