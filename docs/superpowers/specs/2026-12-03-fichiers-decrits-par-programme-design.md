# Fichiers décrits par programme (DISK(longueur)) — conception

## Intention
Tester sans AS400 les programmes qui déclarent `DCL-F f DISK(n) [KEYED(*CHAR:k) KEYLOC(p)]` et lisent/écrivent l'enregistrement dans une DS.
Deux cas réels (confirmés par l'utilisateur) : (1) fichier plat `CRTPF RCDLEN(n)` sans DDS ; (2) fichier physique décrit (schema) lu « à plat » (multi-formats, code type en position 1).

## Non-objectifs
OVERLAY/POS chevauchants à l'écriture, EBCDIC des données (texte conservé tel quel ; l'ordre des clés reste EBCDIC comme aujourd'hui), format fixe (colonnes F/I/O), DATE/TIME/VARCHAR/TIMESTAMP au premier incrément, fichiers IFS, KLIST.

## Approches
1. Image d'octets au cœur des DS : fidèle mais touche DS/INFDS/CLEAR/RESET ; écartée (risque).
2. **Retenue** : DS typées ; conversion octets ↔ sous-zones (par POS) à l'entrée-sortie ; chevauchement refusé à l'écriture.
3. CHAR seulement : ne couvre pas le cas 2 ; écartée.

## Conception (approche 2)
- Un enregistrement = chaîne de n caractères/octets (un caractère = un octet ; les octets numériques sont des caractères 0–255).
- Codec `src/files/record-codec.ts` : encode/décode `CHAR`, `PACKED`, `ZONED`, `INT`, `UNS` (grand-boutiste, signes F/C/D…) ; autres types refusés (« pas encore supporté »). Règles du document de l'utilisateur ; à vérifier IBM i : signe positif écrit (F), zoned négatif.
- `tables.json` : table plate = `{ "recordLength": 40, "rows": ["…40 car.…"], "keys": … }` (cas 1). Cas 2 (incrément 2) : table typée existante, le simulateur fabrique l'enregistrement.
- Parser : `DISK(n)` (1–32766, littéral ou constante) ; `KEYED(*CHAR:k)` et `KEYLOC(p)` obligatoires ensemble (p+k-1 ≤ n) ; KEYLOC sans DISK(n) ou avec fichier externe refusé ; opérations `READ/READE/READP/READPE/CHAIN/WRITE/UPDATE nomfichier DS`, `SETLL/SETGT/DELETE clé nomfichier`.
- Longueurs DS ≠ n : tolérées (troncature à droite en lecture ; blancs en lecture si DS plus longue ; complétion par blancs en écriture) — règle du document, à vérifier IBM i.
- Clés : argument de recherche = octets ; variable ou DS ; clé partielle (m < k) sur SETLL/SETGT/READE/READPE ; m > k refusé. Clé numérique : octets du codec de la variable (packed/int), jamais de la valeur affichée.
- Ordre des clés : existant (`ebcdicKey`) pour CHAR ; clé numérique stockée en packed/int compare en octets.
- Statuts : ceux des fichiers externes (00011 fin, 00012 absent, 01021 doublon…). Level check (CPF4131/01216-01217) : non simulé, longueur différente de `recordLength` = erreur explicite à la déclaration.

## Reste au constructeur
Intégration dans `NativeFile` (zone clé dérivée de l'enregistrement), découpage des fichiers de plus de 400 lignes, messages d'erreur en français, tests `test/files-programme*.test.js`.

## Incrément 2 (après fusion du 1)
Cas 2 : encodage d'une table typée en enregistrement ; DATE, TIME, VARCHAR, TIMESTAMP ; en-têtes multi-formats par POS.

## À vérifier IBM i
Ordre de comparaison d'une clé packed/zoned par octets ; troncature/complétion DS ≠ enregistrement ; signes écrits (F/D).
