// DDS : conversion du source vers le modèle d'écran (même résultat que displays.json via normalizeDisplays)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const out = path.join(__dirname, '..', 'out');
const { importDds, ddsToRaw } = require(path.join(out, 'dds', 'convert'));
const { parseDds } = require(path.join(out, 'dds', 'parse'));
const { normalizeDisplays } = require(path.join(out, 'screens', 'definition'));

const fixture = name => fs.readFileSync(path.join(__dirname, 'dds-fixtures', name), 'utf8');
const L = o => '     A ' + (o.cond || []).map(x => x.padStart(3)).join('').padEnd(9) + (o.rec ? 'R' : ' ') + ' ' +
  (o.name || '').padEnd(10) + (o.ref ? 'R' : ' ') + String(o.len ?? '').padStart(5) + (o.type || ' ') +
  String(o.dec ?? '').padStart(2) + (o.usage || ' ') + String(o.row ?? '').padStart(3) + String(o.col ?? '').padStart(3) + (o.area || '');
const src = (...lines) => lines.join('\n');
const KW = area => L({ area });
const REC = name => L({ rec: 1, name });
const calls = [];
const resolve = (file, field) => { calls.push([file, field]); return { 'CLIREF:CODE': 'zoned(5:0)', 'CLIREF:MONTANT': 'zoned(9:2)', 'CLIREF:NOM': 'char(30)' }[`${file}:${field}`]; };
const imp = (source, resolver = resolve) => importDds(source, 'ECR', resolver, 'ecr.dspf');
const one = source => imp(source).ECR.formats;
const expectJson = (name, json) => normalizeDisplays({ [name]: json }, 'ecr.dspf');

test('écran LISTCLI : conversion identique au displays.json équivalent', () => {
  calls.length = 0;
  const actual = importDds(fixture('listcli.dspf'), 'LISTCLI', resolve, 'listcli.dspf');
  const attrs = (attributes, rest = {}) => ({ attributes, ...rest });
  const expected = expectJson('LISTCLI', {
    indara: true, keys: { CA03: '03' },
    formats: { ECRAN1: {
      overlay: true,
      constants: [
        { row: 1, col: 2, text: 'Annuaire', attributes: [attrs([], { color: 'WHT' })] },
        { row: 3, col: 2, text: 'Ceci est un libelle long qui se   poursuit' },
        { row: 9, col: 2, text: "Ligne'conditionnee", if: 'N40 41' },
      ],
      fields: [
        { name: 'CODE', type: 'zoned(5:0)', usage: 'B', row: 5, col: 10, attributes: [attrs(['RI', 'PC'], { if: '40' })] },
        { name: 'NOM', type: 'char(30)', usage: 'O', row: 6, col: 10, attributes: [attrs(['UL'], { if: 'N40', color: 'BLU' })] },
        { name: 'MONTANT', type: 'zoned(9:2)', usage: 'I', row: 7, col: 10, attributes: [attrs(['RI', 'PC'])] },
        { name: 'CACHE', type: 'zoned(5:0)', usage: 'H' },
      ],
    } },
  });
  assert.deepEqual(actual, expected);
  assert.deepEqual(calls, [['CLIREF', 'CODE']]);
});

test('attribut conditionné : la condition va sur l\'attribut, jamais sur la zone', () => {
  const f = one(src(REC('F1'), L({ name: 'NOM', len: 10, type: 'A', usage: 'O', row: 2, col: 2 }), L({ cond: ['40'], area: 'DSPATR(HI)' })));
  assert.equal(f.F1.fields[0].condition, undefined);
  assert.deepEqual(f.F1.fields[0].attributes, [{ attributes: ['HI'], color: undefined, condition: [{ indicator: 40, negated: false }] }]);
});

test('REFFLD sans table : erreur nommant fichier, zone, format et ligne', () => {
  const s = src(REC('F1'), L({ name: 'ZZZ', ref: 1, usage: 'B', row: 2, col: 2, area: 'REFFLD(CODE *LIBL/INCONNU)' }));
  assert.throws(() => imp(s), /zone ZZZ du format F1 \(ligne 2\).*zone CODE du fichier INCONNU/);
  const noRef = src(REC('F1'), L({ name: 'ZZZ', ref: 1, usage: 'B', row: 2, col: 2 }));
  assert.throws(() => imp(noRef), /zone ZZZ du format F1 \(ligne 2\).*aucun : REF ou REFFLD absent/);
});

test('noms sans casse ni bibliothèque : REF de niveau fichier, REFFLD format/zone', () => {
  calls.length = 0;
  const s = src(KW('REF(*libl/cliref)'), REC('f1'),
    L({ name: 'montant', ref: 1, usage: 'I', row: 2, col: 2 }),
    L({ name: 'x', ref: 1, usage: 'O', row: 3, col: 2, area: 'REFFLD(enreg/nom lib/cliref)' }));
  const f = one(s);
  assert.deepEqual(calls, [['CLIREF', 'MONTANT'], ['CLIREF', 'NOM']]);
  assert.equal(f.F1.fields[1].type.typeName, 'char');
});

test('VALUES(\' \' \'2\' \'4\') : valeurs char, le blanc devient la valeur vide', () => {
  const f = one(src(REC('F1'), L({ name: 'ETAT', len: 1, type: 'A', usage: 'I', row: 2, col: 2, area: "VALUES(' ' '2' '4')" })));
  assert.deepEqual(f.F1.fields[0].values, ['', '2', '4']);
  assert.throws(() => one(src(REC('F1'), L({ name: 'ETAT', len: 1, type: 'A', usage: 'I', row: 2, col: 2, area: 'VALUES()' }))), /VALUES sans valeur \(format F1, ligne 2\)/);
});

test('DATE EDTCDE(Y) et TIME : zones système sans nom', () => {
  const f = one(src(REC('F1'),
    L({ row: 1, col: 60, area: 'DATE' }), L({ area: 'EDTCDE(Y)' }),
    L({ cond: ['10'], row: 1, col: 72, area: 'TIME' })));
  assert.deepEqual(f.F1.system, [
    { system: 'DATE', row: 1, col: 60, length: 8, condition: undefined, editCode: 'Y' },
    { system: 'TIME', row: 1, col: 72, length: 8, condition: [{ indicator: 10, negated: false }] },
  ]);
  assert.throws(() => one(src(REC('F1'), L({ row: 1, col: 60, area: 'USER' }))), /mot-clé USER non géré \(format F1, ligne 2\)/);
  assert.throws(() => one(src(REC('F1'), L({ row: 1, col: 60, area: 'DATE EDTCDE(Z)' }))), /EDTCDE\(Z\) : seul EDTCDE\(Y\) est géré \(format F1, ligne 2\)/);
});

test('sous-fichier SELCLI : fixture identique au displays.json équivalent', () => {
  assert.deepEqual(importDds(fixture('selcli.dspf'), 'SELCLI', resolve, 's'), expectJson('SELCLI', { formats: {
    SFL1: { subfile: {}, fields: [
      { name: 'SCODE', type: 'char(6)', usage: 'O', row: 7, col: 3 }, { name: 'SNOM', type: 'char(30)', usage: 'O', row: 7, col: 12 }] },
    CTL1: { control: { subfile: 'SFL1', size: 50, page: 10, display: '30', displayControl: '31' },
      constants: [{ row: 6, col: 3, text: 'Code' }], fields: [{ name: 'POS', type: 'zoned(4:0)', usage: 'H' }] },
  } }));
});

test('sous-fichier complet : SFLCLR conditionné, SFLEND, SFLCSRRRN(&Z) et zone cachée', () => {
  const s = src(REC('SFL1'), KW('SFL'), L({ name: 'SCODE', len: 6, type: 'A', usage: 'O', row: 7, col: 3 }),
    REC('CTL1'), KW('SFLCTL(SFL1)'), KW('SFLSIZ(0050) SFLPAG(0010)'),
    L({ cond: ['30'], area: 'SFLDSP' }), L({ cond: ['31'], area: 'SFLDSPCTL' }), L({ cond: ['N30'], area: 'SFLCLR' }),
    L({ cond: ['90'], area: 'SFLEND(*MORE)' }), KW('SFLCSRRRN(&Z)'),
    L({ name: 'Z', len: 4, type: 'S', dec: 0, usage: 'H' }));
  const f = one(s);
  assert.deepEqual(f.CTL1.control, {
    subfile: 'SFL1', size: 50, page: 10, display: [{ indicator: 30, negated: false }], displayControl: [{ indicator: 31, negated: false }],
    clear: [{ indicator: 30, negated: true }], end: { condition: [{ indicator: 90, negated: false }], text: '*MORE' }, cursorRrn: 'Z',
  });
  assert.equal(f.SFL1.fields.length, 1);
  const bar = one(s.replace('SFLEND(*MORE)', 'SFLEND(*SCRBAR)').replace(L({ cond: ['90'], area: 'SFLEND(*SCRBAR)' }), KW('SFLEND(*SCRBAR)')));
  assert.deepEqual(bar.CTL1.control.end, { condition: null, text: 'scrbar' });
});

test('SFLEND(*SCRBAR) conditionné par un indicateur : forme { if, text: scrbar }', () => {
  const f = one(src(REC('S'), KW('SFL'), L({ name: 'X', len: 3, type: 'A', usage: 'O', row: 7, col: 3 }), REC('C'), KW('SFLCTL(S) SFLSIZ(10) SFLPAG(5)'), L({ cond: ['63'], area: 'SFLEND(*SCRBAR)' })));
  assert.deepEqual(f.C.control.end, { condition: [{ indicator: 63, negated: false }], text: 'scrbar' });
});

test('sous-fichier : refus précis (SFLSIZ seul, SFLPAG manquant, SFLEND inconnu, SFLCSRRRN sans &)', () => {
  assert.throws(() => one(src(REC('C'), KW('SFLSIZ(10)'))), /SFLSIZ sans SFLCTL \(format C, ligne 2\)/);
  assert.throws(() => one(src(REC('S'), KW('SFL'), REC('C'), KW('SFLCTL(S)'), KW('SFLSIZ(10)'))), /SFLSIZ et SFLPAG sont obligatoires \(format C, ligne 4\)/);
  assert.throws(() => one(src(REC('C'), KW('SFLCTL(S) SFLSIZ(10) SFLPAG(5) SFLEND(*AUTRE)'))), /SFLEND\(\*AUTRE\).*\(format C, ligne 2\)/);
  assert.throws(() => one(src(REC('C'), KW('SFLCTL(S) SFLSIZ(10) SFLPAG(5) SFLCSRRRN(Z)'))), /SFLCSRRRN\(Z\) : &zone attendu \(format C, ligne 2\)/);
  assert.throws(() => one(src(REC('C'), KW('SFLCTL(S) SFLSIZ(10) SFLPAG(5) SFLPAG(6)'))), /SFLPAG déclaré deux fois \(format C, ligne 2\)/);
});

test('fenêtre POPUP : fixture identique, *NOMSGLIN et USRRSTDSP', () => {
  assert.deepEqual(importDds(fixture('popup.dspf'), 'POPUP', resolve, 'p'), expectJson('POPUP', { formats: { POPUP: {
    window: { row: 5, col: 10, height: 8, width: 40, title: ' Choix ', border: { color: 'BLU', attributes: ['RI'] } },
    constants: [{ row: 2, col: 3, text: 'Confirmer ?' }],
  } } }));
  const f = one(src(REC('W'), KW('WINDOW(2 3 10 30 *NOMSGLIN)'), KW('USRRSTDSP'), KW("WDWTITLE((*TEXT ' X ') (*COLOR WHT) (*DSPATR HI))")));
  assert.deepEqual(f.W.window, { row: 2, col: 3, height: 10, width: 30, noMsgLine: true, title: ' X ' });
  assert.equal(f.W.userRestore, true);
});

test('fenêtre : paramètres invalides refusés avec le n° de ligne', () => {
  assert.throws(() => one(src(REC('W'), KW('WINDOW(2 3 10)'))), /WINDOW\(2 3 10\) : quatre entiers.*\(format W, ligne 2\)/);
  assert.throws(() => one(src(REC('W'), KW('WINDOW(2 3 10 30)'), KW('WDWBORDER((*CHAR \'.:.:.:.:\'))'))), /WDWBORDER : groupe "\*CHAR" non géré \(format W, ligne 3\)/);
  assert.throws(() => one(src(REC('W'), KW('WINDOW(2 3 10 30)'), KW('WDWTITLE((*COLOR WHT))'))), /WDWTITLE : groupe \(\*TEXT 'texte'\) manquant \(format W, ligne 3\)/);
  assert.throws(() => one(src(REC('W'), KW('WDWBORDER((*COLOR BLU))'))), /WDWBORDER sans WINDOW \(format W, ligne 2\)/);
  assert.throws(() => one(src(REC('W'), KW('WINDOW(2 3 10 30)'), KW('WDWTITLE((*TEXT &ZT))'))), /WDWTITLE : groupe "\*TEXT" non géré/);
});

test('ASSUME avec constante', () => {
  const f = one(src(REC('BLANKFMT'), KW('ASSUME'), L({ row: 1, col: 2, area: "' '" })));
  assert.equal(f.BLANKFMT.assume, true);
  assert.deepEqual(f.BLANKFMT.constants.map(c => c.text), [' ']);
});

test('PRINT et DSPSIZ(24 80 *DS3) acceptés ; touches CA/CF sans indicateur', () => {
  const f = imp(src(KW('DSPSIZ(24 80 *DS3)'), KW('PRINT'), KW('CF05'), KW("CA12(12 'F12=Retour')"), REC('F1')));
  assert.deepEqual([...f.ECR.keys], [['CF05', null], ['CA12', 12]]);
  assert.deepEqual(imp(src(KW('DSPSIZ(24 80)'), REC('F1'))).ECR.keys.size, 0);
});

test('refus : DSPSIZ(27 132), mot-clé inconnu à chaque niveau, avec n° de ligne', () => {
  assert.throws(() => imp(src(KW('DSPSIZ(27 132 *DS4)'), REC('F1'))), /DSPSIZ\(27 132 \*DS4\) : seul l'écran 24 x 80.*niveau fichier, ligne 1/);
  assert.throws(() => imp(src(KW('DSPSIZ(24 80 *DS3) (27 132 *DS4)'), REC('F1'))), /paramètres entre parenthèses sans mot-clé.*ligne 1/);
  assert.throws(() => imp(src(REC('F1'), KW('OVERLAY'), KW('CHKMSGID(X)'))), /mot-clé CHKMSGID non géré \(format F1, ligne 3\)/);
  assert.throws(() => imp(src(KW('INDARA'), KW('ALARM'), REC('F1'))), /mot-clé ALARM non géré \(niveau fichier, ligne 2\)/);
  assert.throws(() => imp(src(REC('F1'), L({ name: 'A', len: 3, type: 'A', usage: 'O', row: 2, col: 2, area: 'EDTCDE(1)' }))), /mot-clé EDTCDE non géré \(format F1, ligne 2\)/);
  assert.throws(() => imp(src(REC('F1'), L({ row: 2, col: 2, area: "'T' ERASE" }))), /mot-clé ERASE non géré \(format F1, ligne 2\)/);
  assert.throws(() => imp(src(REC('F1'), KW('DSPATR(HI)'))), /mot-clé DSPATR non géré \(format F1, ligne 2\)/);
  assert.throws(() => imp(src(REC('F1'), L({ name: 'A', len: 3, type: 'A', usage: 'O', row: 2, col: 2, area: 'SFLNXTCHG' }))), /mot-clé SFLNXTCHG non géré \(format F1, ligne 2\)/);
});

test('mot-clé que le modèle ne conditionne pas, conditionné par indicateur : refusé (jamais perdu en silence)', () => {
  assert.throws(() => one(src(REC('F1'), L({ cond: ['60'], area: 'OVERLAY' }))), /OVERLAY conditionné par indicateur \(60\).*\(format F1, ligne 2\)/);
  assert.throws(() => one(src(REC('F1'), L({ name: 'A', len: 5, type: 'A', usage: 'I', row: 2, col: 2 }), L({ cond: ['60'], area: "VALUES('A')" }))), /VALUES conditionné.*ligne 3/);
  assert.throws(() => imp(src(L({ cond: ['60'], area: 'CA03(03)' }), REC('F1'))), /CA03 conditionné.*niveau fichier, ligne 1/);
  assert.equal(one(src(REC('F1'), L({ cond: ['60'], row: 2, col: 2, area: "'T' DSPATR(HI)" }))).F1.constants[0].attributes.length, 1);
});

test("ligne de mots-clés sans indicateur sous un élément conditionné : prolonge l'élément", () => {
  const c40 = [{ indicator: 40, negated: false }];
  const f = one(src(REC('F1'),
    L({ cond: ['40'], name: 'X', len: 5, type: 'A', usage: 'I', row: 2, col: 2 }), KW('CHECK(LC)'), KW("VALUES('A')"),
    L({ cond: ['10'], row: 1, col: 60, area: 'DATE' }), KW('EDTCDE(Y)')));
  assert.deepEqual([f.F1.fields[0].condition, f.F1.fields[0].lc, f.F1.fields[0].values], [c40, true, ['A']]);
  assert.equal(f.F1.system[0].editCode, 'Y');
  calls.length = 0;
  const g = one(src(KW('REF(CLIREF)'), REC('F1'), L({ cond: ['40'], name: 'CODE', ref: 1, usage: 'B', row: 2, col: 2 }), KW('REFFLD(CODE)')));
  assert.deepEqual([g.F1.fields[0].condition, calls[0]], [c40, ['CLIREF', 'CODE']]);
});

test("ligne de mots-clés avec une condition DIFFÉRENTE de celle de l'élément : refusée sans « undefined »", () => {
  const bad = src(REC('F1'), L({ cond: ['40'], name: 'X', len: 5, type: 'A', usage: 'I', row: 2, col: 2 }), L({ cond: ['41'], area: "VALUES('A')" }));
  assert.throws(() => one(bad), err => /VALUES conditionné par indicateur \(41\).*format F1, ligne 3/.test(err.message) && !/undefined/.test(err.message));
  const sans = src(REC('F1'), L({ name: 'X', len: 5, type: 'A', usage: 'I', row: 2, col: 2 }), L({ cond: ['41'], area: "VALUES('A')" }));
  assert.throws(() => one(sans), err => /VALUES conditionné par indicateur \(41\)/.test(err.message) && !/undefined/.test(err.message));
});

test('DSPATR sur zone système : attribut conservé, avec la condition de sa ligne', () => {
  const f = one(src(REC('F1'), L({ row: 1, col: 60, area: 'DATE DSPATR(HI)' }), L({ cond: ['40'], area: 'DSPATR(RI)' })));
  assert.deepEqual(f.F1.system[0].attributes, [
    { attributes: ['HI'], color: undefined, condition: undefined },
    { attributes: ['RI'], color: undefined, condition: [{ indicator: 40, negated: false }] },
  ]);
});

test("DSPATR sur la ligne d'un élément conditionné : l'attribut porte la condition de l'élément", () => {
  const f = one(src(REC('F1'), L({ cond: ['40'], name: 'X', len: 5, type: 'A', usage: 'O', row: 2, col: 2, area: 'DSPATR(HI)' })));
  const c40 = [{ indicator: 40, negated: false }];
  assert.deepEqual([f.F1.fields[0].condition, f.F1.fields[0].attributes[0].condition], [c40, c40]);
});

test('format : condition sur la ligne R refusée ; zone H avec position refusée', () => {
  assert.throws(() => imp(src(L({ cond: ['40'], rec: 1, name: 'F1' }))), /format F1, ligne 1 : un format .* ne porte aucun indicateur/);
  assert.throws(() => one(src(REC('F1'), L({ name: 'CACHE', len: 5, type: 'A', usage: 'H', row: 2, col: 2 }))), /zone CACHE : usage H sans position.*\(format F1, ligne 2\)/);
});

test('deux formats de même nom refusés', () => {
  assert.throws(() => imp(src(REC('F1'), REC('f1'))), /format F1, ligne 2 : le format F1 est déjà déclaré/);
});

test('un format (colonne 17 = R) portant longueur, type ou position est refusé', () => {
  const bad = o => () => imp(src(L({ rec: 1, name: 'F1', ...o })));
  assert.throws(bad({ len: 10 }), /format F1, ligne 1 : un format .* ne porte ni longueur/);
  assert.throws(bad({ type: 'A' }), /format F1, ligne 1 : un format/);
  assert.throws(bad({ row: 2, col: 2 }), /format F1, ligne 1 : un format/);
  assert.throws(bad({ ref: 1 }), /format F1, ligne 1 : un format/);
});

test('tailles et positions invalides : erreur avec le n° de ligne', () => {
  const field = o => () => imp(src(REC('F1'), L({ name: 'A', usage: 'O', row: 2, col: 2, ...o })));
  assert.throws(field({ len: 0, type: 'A' }), /zone A : longueur 1 ou plus obligatoire, trouvé 0 \(format F1, ligne 2\)/);
  assert.throws(field({ type: 'A' }), /zone A : longueur 1 ou plus obligatoire, trouvé aucune \(format F1, ligne 2\)/);
  assert.throws(field({ len: 5, type: 'A', row: 0 }), /ligne 0 invalide.*\(format F1, ligne 2\)/);
  assert.throws(field({ len: 5, type: 'A', col: 0 }), /colonne 0 invalide.*\(format F1, ligne 2\)/);
  assert.throws(field({ len: 5, type: 'A', row: undefined, col: undefined }), /ligne et colonne obligatoires \(sauf usage H\) \(format F1, ligne 2\)/);
  assert.throws(() => imp(src(REC('F1'), L({ row: 0, col: 2, area: "'T'" }))), /ligne 0 invalide.*\(format F1, ligne 2\)/);
  assert.throws(() => imp(src(REC('F1'), L({ row: 3, col: 2, area: "''" }))), /constante vide \(format F1, ligne 2\)/);
});

test('types de données : A, S, P, blanc ; B et autres refusés', () => {
  const t = o => one(src(REC('F1'), L({ name: 'A', len: 7, usage: 'O', row: 2, col: 2, ...o }))).F1.fields[0].type;
  assert.deepEqual([t({ type: 'A' }).typeName, t({ type: 'S', dec: 2 }).decimals, t({ type: 'P', dec: 1 }).typeName], ['char', 2, 'zoned']);
  assert.equal(t({}).typeName, 'char');
  assert.equal(t({ dec: 2 }).typeName, 'zoned');
  assert.throws(() => t({ type: 'B' }), /zone A : type de données B non géré \(A, S et P sont gérés\) \(format F1, ligne 2\)/);
  assert.throws(() => t({ type: 'A', dec: 1 }), /décimales interdites/);
});

test('zone par référence avec longueur ou type : refusée ; usage blanc = sortie', () => {
  const s = o => src(KW('REF(CLIREF)'), REC('F1'), L({ name: 'CODE', ref: 1, row: 2, col: 2, ...o }));
  assert.throws(() => imp(s({ len: 5 })), /zone CODE : longueur et type ne se combinent pas avec R.*\(format F1, ligne 3\)/);
  assert.equal(imp(s({})).ECR.formats.F1.fields[0].usage, 'O');
});

test('CHECK(LC) conserve les minuscules ; autre CHECK, REFFLD sans R, DSPATR(&zone) refusés', () => {
  const f = (area, o = {}) => () => one(src(REC('F1'), L({ name: 'A', len: 5, type: 'A', usage: 'I', row: 2, col: 2, area, ...o })));
  assert.equal(f('CHECK(LC)')().F1.fields[0].lc, true);
  assert.throws(f('CHECK(ME)'), /CHECK\(ME\) : seul CHECK\(LC\) est géré \(format F1, ligne 2\)/);
  assert.throws(f('REFFLD(X)'), /zone A : REFFLD exige R en colonne 29 \(format F1, ligne 2\)/);
  assert.throws(f('DSPATR(&ZA)'), /DSPATR\(&ZA\) : valeurs fixes attendues.*ligne 2/);
  assert.throws(f('COLOR(RED BLU)'), /COLOR\(RED BLU\) : une seule couleur/);
});

test('ddsToRaw : objet brut à la forme displays.json, avant normalisation', () => {
  const raw = ddsToRaw(src(KW('INDARA'), REC('F1'), KW('OVERLAY'), L({ name: 'A', len: 5, type: 'A', usage: 'O', row: 2, col: 2 })), 'ECR', resolve, 'r');
  assert.deepEqual(raw, { ECR: { keys: {}, indara: true, formats: { F1: { keys: {}, constants: [], fields: [{ name: 'A', type: 'char(5)', usage: 'O', row: 2, col: 2 }], overlay: true } } } });
});

test('BOM UTF-8 en tête de source ignoré (analyseur et conversion)', () => {
  const s = '﻿' + src(REC('F1'), L({ name: 'A', len: 5, type: 'A', usage: 'O', row: 2, col: 2 }));
  assert.equal(parseDds(s, 'b.dspf')[0].kind, 'record');
  assert.equal(imp(s).ECR.formats.F1.fields.length, 1);
});

const CTL = (...more) => src(REC('S'), KW('SFL'), L({ name: 'X', len: 3, type: 'A', usage: 'O', row: 7, col: 3 }), REC('C'), KW('SFLCTL(S) SFLSIZ(10) SFLPAG(5)'), ...more);

test('SFLRCDNBR : la zone du contrôle devient recordNumber', () => {
  const f = one(CTL(L({ name: 'RRN', len: 4, type: 'S', dec: 0, usage: 'H', area: 'SFLRCDNBR' })));
  assert.equal(f.C.control.recordNumber, 'RRN');
});

test('SFLRCDNBR : refus précis (CURSOR, hors contrôle, deux fois, zone non numérique ou décimale)', () => {
  const rrn = (name, area = 'SFLRCDNBR', o = {}) => L({ name, len: 4, type: 'S', dec: 0, usage: 'H', area, ...o });
  assert.throws(() => one(CTL(rrn('RRN', 'SFLRCDNBR(CURSOR)'))), /SFLRCDNBR\(CURSOR\) non géré/);
  assert.throws(() => one(src(REC('F'), rrn('RRN'))), /SFLRCDNBR hors d'un format SFLCTL/);
  assert.throws(() => one(CTL(rrn('A'), rrn('B'))), /SFLRCDNBR déclaré deux fois/);
  assert.throws(() => one(CTL(L({ name: 'RRN', len: 4, type: 'A', usage: 'H', area: 'SFLRCDNBR' }))), /recordNumber.*numérique.*sans décimales/);
  assert.throws(() => one(CTL(rrn('RRN', 'SFLRCDNBR', { dec: 2 }))), /recordNumber.*numérique.*sans décimales/);
});

test('SFLCSRRRN : la zone doit être cachée, numérique, sans décimales et déclarée', () => {
  const z = o => L({ name: 'Z', len: 5, type: 'S', dec: 0, usage: 'H', ...o });
  const csr = (...f) => src(REC('S'), KW('SFL'), L({ name: 'X', len: 3, type: 'A', usage: 'O', row: 7, col: 3 }), REC('C'), KW('SFLCTL(S) SFLSIZ(10) SFLPAG(5) SFLCSRRRN(&Z)'), ...f);
  assert.equal(one(csr(z({}))).C.control.cursorRrn, 'Z');
  assert.throws(() => one(csr()), /cursorRrn.*zone cachée/);
  assert.throws(() => one(csr(z({ usage: 'B', row: 3, col: 3 }))), /cursorRrn.*zone cachée/);
  assert.throws(() => one(csr(z({ dec: 2 }))), /cursorRrn.*zone cachée/);
  assert.throws(() => one(csr(z({ type: 'A', dec: undefined }))), /cursorRrn.*zone cachée/);
});
