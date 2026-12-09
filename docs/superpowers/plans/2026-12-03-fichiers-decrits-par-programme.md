# Fichiers décrits par programme (incrément 1 : fichier plat) — plan

> **Pour l'exécutant :** superpowers:executing-plans (session unique). Cases `- [ ]` à cocher. TDD : test rouge, code, vert. Contrôle final `npm run --silent check`.

**Objectif :** `DCL-F f DISK(n) [KEYED(*CHAR:k) KEYLOC(p)]` sur un fichier plat de `tables.json` (lignes en texte), lu/écrit par DS.
**Architecture :** la table plate est normalisée en une zone `RECORD` char(n) ; `READ`/`WRITE`… décodent/encodent la DS par POS à l'entrée-sortie (codec) ; la clé est une zone virtuelle lue dans RECORD à KEYLOC.
**Spec :** `docs/superpowers/specs/2026-12-03-fichiers-decrits-par-programme-design.md` (lire d'abord).

## Contraintes globales
- Aucun fichier de `src/` ou `test/` > 400 lignes (`npm run check-size`) ; découper sinon. Messages d'erreur en français. Branche `feat/fichiers-programme`, commits en français avec la ligne `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`.
- Tout ce qui n'est pas géré est refusé : `unsupported(...)` (`src/parser/constants.ts`) ; test dans `test/unsupported-operations.test.js`.
- Un caractère = un octet ; les octets numériques (packed, int) sont des caractères 0–255. Zoned = chiffres texte, dernier chiffre `J`–`R` (`}` pour 0) si négatif (D0–D9 EBCDIC).

## Revue ciblée (cas piégeux, un test chacun)
DS plus courte/plus longue que n ; clé partielle `SETLL 'CLI'` (3 octets comparés, pas de blancs ajoutés) ; clé plus longue que k refusée ; ligne de `tables.json` de longueur ≠ n ; DS avec sous-zones qui se chevauchent à l'écriture ; WRITE d'une clé en double (01021).

### Tâche 1 : codec d'enregistrement
**Fichiers :** créer `src/files/record-codec.ts` ; test `test/files-programme-codec.test.js`.
**Produit :** `byteSize(type: DataTypeNode): number` ; `encodeField(type: DataTypeNode, value: number | string): string` ; `decodeField(type: DataTypeNode, bytes: string): number | string`. Types : `char`, `packed`, `zoned`, `int` (3/5/10/20 = 1/2/4/8 octets), `uns` ; tout autre → `NotSupportedError` (« type X non supporté dans un fichier décrit par programme »). Grand-boutiste, complément à deux pour int.
- [ ] Tests (valeurs de la spec/du document) : `packed(5:2)` −123.45 ↔ `'\x12\x34\x5D'` ; `packed(4:0)` 42 ↔ `'\x00\x04\x2F'` (positif = F) ; `zoned(5:2)` −123.45 ↔ `'1234N'` ; `int(10)` 258 ↔ `'\x00\x00\x01\x02'`, −1 ↔ `'\xFF\xFF\xFF\xFF'` ; `uns(5)` 65535 ↔ `'\xFF\xFF'` ; `char(4)` 'AB' ↔ `'AB  '` ; `date` refusé ; aller-retour sur chaque type.
- [ ] Implémenter, lancer `node scripts/check.js test/files-programme-codec.test.js`, committer.

### Tâche 2 : analyse de DISK(n), KEYED(*CHAR:k), KEYLOC(p)
**Fichiers :** modifier `src/parser/files.ts` (`DISK` ligne ~39, `KEYED`, mot-clé `keyloc` ajouté plus tôt avec un refus motivé), `src/types.ts` (`FileDeclarationNode.recordLength?`, `keyLength?`, `keyLoc?`) ; test `test/files-programme-declaration.test.js`.
- [ ] Tests : `parse` accepte `dcl-f f disk(40) usage(*update:*output) keyed(*char:6) keyloc(1);` (nœud : `recordLength 40, keyLength 6, keyLoc 1, keyed true`) ; `disk(*ext)` inchangé ; refusés (message précis) : `disk(0)`, `disk(32767)`, `disk(x)` variable, `keyloc` sans `disk(n)` (« KEYLOC ne vaut que pour un fichier décrit par programme »), `keyed(*char:6)` sans `keyloc`, `keyloc(0)`, `keyloc(36)` avec k=6 et n=40 (dépasse), `keyed` simple avec `disk(n)` (clé de longueur inconnue), `keyed(*char:6)` sans `disk(n)`, `likefile`/`extfile`/`extdesc`/`rename`/`prefix` combinés à `disk(n)`, `disk(n)` sur `workstn`. `disk(n)` accepte une constante nommée (`dcl-c`) déjà déclarée.
- [ ] Remplacer le refus actuel `DISK(...)` et le refus `KEYLOC` de `src/parser/files.ts` ; adapter `test/unsupported-operations.test.js` (retirer `keyloc` des refus généraux).

### Tâche 3 : table plate dans tables.json
**Fichiers :** `src/context.ts` (`normalizeTables`, `TableDefinition.recordLength?: number`) ; test `test/context.test.js` (ajouts).
**Produit :** `{ "recordLength": 40, "rows": ["…"] }` → `{ columns: [{ name: 'RECORD', type: 'char(40)' }], data: [{ RECORD: '…' }], recordLength: 40 }`.
- [ ] Tests : normalisation ci-dessus ; refus : `rows` sans `recordLength`, `recordLength` hors 1–32766 ou non entier, ligne non texte, ligne de longueur ≠ `recordLength` (« ligne 2 : 38 caractères, 40 attendus »), `recordLength` avec `schema`/`data`/`members`.
- [ ] Implémenter, committer.

### Tâche 4 : déclaration du fichier et zone clé virtuelle
**Fichiers :** `src/interpreter/files/declare.ts` (branche `node.recordLength`, fonction dédiée dans un nouveau `src/interpreter/files/program-described.ts`), `src/files/native-file.ts`, `keys.ts`, `writing.ts` (option `virtualKeys`), `src/interpreter/state.ts` (`FileState.record?: { length: number; keyLoc: number; keyLength: number }`) ; test `test/files-programme-declaration.test.js`.
**Interfaces :** `NativeFile` accepte `options.virtualKeys?: { [zone: string]: (row: any) => any }` ; la clé du fichier est la zone virtuelle `KEY` (= `RECORD.slice(keyLoc-1, keyLoc-1+keyLength)`), lue partout où le code lit `row[colonne]` pour une zone clé (`entryOf`, `valueOfRow`, `duplicates`). `programKey` : ordre des clés = `ebcdicKey` si tous les caractères sont invariants EBCDIC, sinon code d'octet brut (clés packed/int).
- [ ] Tests : fichier absent de `tables.json` ou sans `recordLength` → erreur explicite ; `recordLength` de la table ≠ `DISK(n)` → « longueur d'enregistrement 40 déclarée, 30 dans tables.json (level check CPF4131 non simulé) » ; table avec `rows` non triées et `keyed` → lecture dans l'ordre de la clé.
- [ ] Implémenter, committer.

### Tâche 5 : lecture (READ, READE, READP, READPE, CHAIN) et positionnement (SETLL, SETGT)
**Fichiers :** `src/interpreter/files/operations.ts`, `ds-io.ts` (contrôle DS : fichier décrit par programme = DS libre, `LEN`/POS quelconques, pas de LIKEREC), nouveau `src/interpreter/files/program-io.ts` (`decodeRecord(s, ds, state, record)` ; `encodeKey(s, value, state): string`).
**Règles :** syntaxe `read f ds;` / `chain cle f ds;` (nom du fichier, pas de format). DS plus courte que n : troncature à droite ; plus longue : blancs après n. Chaque sous-zone de la DS est décodée par `decodeField` depuis sa position `start`. Clé d'argument : valeur `char`/`zoned` → texte, `packed`/`int` → `encodeField` ; DS en argument → ses octets (sans `%KDS`). Clé partielle (longueur m < k) acceptée sur SETLL, SETGT, READE, READPE et CHAIN ; m > k refusé.
- [ ] Tests (fichier de 40 octets de la spec, voir document de l'utilisateur) : `chain 'CLI001' f ds` trouve ; `%found` faux pour clé absente ; `read` ×n jusqu'à `%eof` en ordre de clé ; `readp` ; `reade 'CLI001'` ; `setll 'CLI' f; read f ds` (clé partielle) ; `setll` clé de 7 octets refusé ; sous-zones `char(6)`, `char(15)`, `packed(9:2)`, `int(10)` décodées (ex. solde `123.45`, `nbcmd 258`) ; DS de 10 octets (troncature) et de 50 octets (blancs) ; clé numérique `chain 1234 f ds` avec `keyed(*char:4)` sur `packed(7:0)`.
- [ ] Implémenter, committer.

### Tâche 6 : écriture (WRITE, UPDATE, DELETE)
**Fichiers :** `src/interpreter/files/changes.ts`, `program-io.ts` (`encodeRecord(s, ds, state): string`).
**Règles :** `write f ds;` / `update f ds;` encodent la DS (sous-zones par position) en n caractères ; DS plus courte → complétée de blancs, plus longue → tronquée ; sous-zones qui se chevauchent → erreur « sous-zones X et Y de la DS se chevauchent : écriture ambiguë » ; `update` exige une lecture préalable (01221) comme pour les fichiers externes ; `%fields` refusé ; `delete cle f;` comme les fichiers externes.
- [ ] Tests : `write` d'une ligne puis `chain` la relit (solde −123.45) ; doublon de clé → statut 01021 ; `update` après `chain` modifie `solde += 150.50` et `nbcmd += 1`, relu identique ; DS courte/longue ; chevauchement refusé ; `update` sans lecture → 01221 ; `delete 'CLI001' f` ; table du contexte mise à jour (`ctx.tables.F.data[…].RECORD`).
- [ ] Implémenter, committer.

### Tâche 7 : documentation et contrôle final
**Fichiers :** `readme.md` (nom en minuscules ; section « Fichiers natifs »).
- [ ] Paragraphe README : table plate (`recordLength`, `rows`), types gérés, DS et longueurs, clés partielles, ce qui reste refusé (DATE/TIME/VARCHAR/TIMESTAMP, physique lu à plat = incrément 2).
- [ ] `npm run --silent check` doit afficher une ligne verte ; vérifier `git status` (ne pas committer `.vscode/launch.json` ni `scripts/demo-sous-fichier.js`), puis `git add readme.md src test`.
- [ ] Commit ; fusion dans `main` et poussée **seulement sur demande**.

## À vérifier IBM i (renvoyé à l'utilisateur)
Ordre d'une clé packed/zoned par octets ; troncature et complétion DS ≠ enregistrement ; signe écrit F/D ; clé numérique passée en variable `packed` ; statut du WRITE d'une DS de longueur ≠ n.
