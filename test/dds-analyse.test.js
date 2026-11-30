// DDS : analyseur de source en colonnes (fichier écran)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { parseDds } = require(path.join(__dirname, '..', 'out', 'dds', 'parse'));

const fixture = name => parseDds(fs.readFileSync(path.join(__dirname, 'dds-fixtures', name), 'utf8'), name);
// Construit une ligne DDS : o = { cond: ['N40'], rec, name, ref, len, type, dec, usage, row, col, area }
const L = o => '     A ' + (o.cond || []).map(x => x.padStart(3)).join('').padEnd(9) + (o.rec ? 'R' : ' ') + ' ' +
  (o.name || '').padEnd(10) + (o.ref ? 'R' : ' ') + String(o.len ?? '').padStart(5) + (o.type || ' ') +
  String(o.dec ?? '').padStart(2) + (o.usage || ' ') + String(o.row ?? '').padStart(3) + String(o.col ?? '').padStart(3) + (o.area || '');
const parse = (...lines) => parseDds(lines.join('\n'), 'T.dspf');
const F1 = L({ rec: 1, name: 'F1' });
const kw = (name, args, line, conditions = []) => (args === undefined ? { name, line, conditions } : { name, args, line, conditions });
const on = (indicator, negated = false) => ({ indicator, negated });

test('mots-clés de niveau fichier : un élément file', () => {
  const items = fixture('listcli.dspf');
  assert.equal(items[0].kind, 'file');
  assert.equal(items[0].line, 2);
  assert.deepEqual(items[0].keywords, [kw('DSPSIZ', '24 80 *DS3', 2), kw('INDARA', undefined, 3), kw('CA03', "03 'F3=Quitter'", 4)]);
});

test('format simple : record, OVERLAY, constantes, COLOR', () => {
  const items = fixture('listcli.dspf');
  assert.deepEqual(items.map(i => i.kind), ['file', 'record', 'constant', 'constant', 'field', 'field', 'field', 'constant', 'field']);
  assert.equal(items[1].name, 'ECRAN1');
  assert.deepEqual(items[1].keywords, [kw('OVERLAY', undefined, 6)]);
  assert.equal(items[2].text, 'Annuaire');
  assert.deepEqual([items[2].row, items[2].col], [1, 2]);
  assert.deepEqual(items[2].keywords, [kw('COLOR', 'WHT', 8)]);
});

test('littéral sur deux lignes par "-" : un seul littéral, blancs de tête conservés', () => {
  const c = fixture('listcli.dspf')[3];
  assert.equal(c.text, 'Ceci est un libelle long qui se   poursuit');
  assert.equal(c.line, 9);
});

test('zone par référence + REFFLD, ligne de condition + mot-clé', () => {
  const f = fixture('listcli.dspf')[4];
  assert.equal(f.name, 'CODE');
  assert.equal(f.referenced, true);
  assert.equal(f.length, undefined);
  assert.equal(f.usage, 'B');
  assert.deepEqual([f.row, f.col], [5, 10]);
  assert.deepEqual(f.keywords, [
    kw('REFFLD', 'CLIENT/CODE *LIBL/CLIREF', 11),
    kw('DSPATR', 'RI PC', 12, [on(40)]),
  ]);
});

test('zone avec longueur/type/usage, condition N40 sur ligne de mots-clés', () => {
  const f = fixture('listcli.dspf')[5];
  assert.deepEqual([f.name, f.referenced, f.length, f.type, f.decimals, f.usage], ['NOM', false, 30, 'A', undefined, 'O']);
  assert.deepEqual(f.keywords, [kw('DSPATR', 'UL', 14, [on(40, true)]), kw('COLOR', 'BLU', 14, [on(40, true)])]);
});

test('mot-clé sur deux lignes par "+" : blancs de tête ignorés', () => {
  const f = fixture('listcli.dspf')[6];
  assert.deepEqual([f.name, f.length, f.type, f.decimals, f.usage], ['MONTANT', 9, 'S', 2, 'I']);
  assert.deepEqual(f.keywords, [kw('DSPATR', 'RI PC', 15)]);
});

test('constante conditionnée par deux indicateurs, apostrophe doublée', () => {
  const c = fixture('listcli.dspf')[7];
  assert.equal(c.kind, 'constant');
  assert.equal(c.text, "Ligne'conditionnee");
  assert.deepEqual(c.conditions, [on(40, true), on(41)]);
});

test('zone cachée H sans position', () => {
  const f = fixture('listcli.dspf')[8];
  assert.deepEqual([f.name, f.length, f.type, f.decimals, f.usage, f.row, f.col], ['CACHE', 5, 'P', 0, 'H', undefined, undefined]);
});

test('fenêtre : WINDOW, WDWTITLE continué par "+", parenthèses imbriquées', () => {
  const [rec, cst] = fixture('popup.dspf');
  assert.deepEqual(rec.keywords, [
    kw('WINDOW', '5 10 8 40', 2),
    kw('WDWTITLE', "(*TEXT ' Choix ') (*COLOR WHT)", 3),
    kw('WDWBORDER', '(*COLOR BLU) (*DSPATR RI)', 5),
  ]);
  assert.equal(cst.text, 'Confirmer ?');
});

test('format SFL / SFLCTL, SFLSIZ, zone cachée, mots-clés conditionnés', () => {
  const items = fixture('selcli.dspf');
  assert.deepEqual(items.map(i => i.name ?? i.text), ['SFL1', 'SCODE', 'SNOM', 'CTL1', 'POS', 'Code']);
  assert.deepEqual(items[0].keywords.map(k => k.name), ['SFL']);
  assert.deepEqual(items[3].keywords, [
    kw('SFLCTL', 'SFL1', 6),
    kw('SFLSIZ', '0050', 7),
    kw('SFLPAG', '0010', 7),
    kw('SFLDSP', undefined, 8, [on(30)]),
    kw('SFLDSPCTL', undefined, 9, [on(31)]),
  ]);
  assert.equal(items[4].usage, 'H');
});

test('commentaires, lignes vides, CRLF et LF', () => {
  const lines = ['     A* commentaire', '', F1, '     A*', L({ row: 1, col: 1, area: "'x'" })];
  for (const nl of ['\n', '\r\n']) {
    const items = parseDds(lines.join(nl) + nl, 'T.dspf');
    assert.deepEqual(items.map(i => i.kind), ['record', 'constant']);
    assert.equal(items[1].line, 5);
  }
});

test('indicateurs : trois indicateurs sur une ligne', () => {
  const [, f] = parse(F1, L({ cond: ['N10', '20', 'N30'], name: 'A1', len: 1, type: 'A', usage: 'O', row: 1, col: 1 }));
  assert.deepEqual(f.conditions, [on(10, true), on(20), on(30, true)]);
});

test('erreur : indicateur hors 01-99', () => {
  assert.throws(() => parse(F1, L({ cond: ['00'], area: 'COLOR(RED)' })), /T\.dspf ligne 2.*indicateur.*01-99/);
  assert.throws(() => parse(F1, L({ cond: ['4X'], area: 'COLOR(RED)' })), /ligne 2.*indicateur/);
});

test('erreur : colonne 6 différente de A', () => {
  assert.throws(() => parse(F1.replace('A', 'B')), /T\.dspf ligne 1.*colonne 6.*"A"/);
  assert.throws(() => parse('00010'), /ligne 1.*trop courte.*colonne 6/);
});

test('erreur : usage, type, longueur, ligne/colonne', () => {
  const f = o => parse(F1, L({ name: 'Z', len: 5, type: 'A', usage: 'O', row: 1, col: 1, ...o }));
  assert.throws(() => f({ usage: 'X' }), /ligne 2.*usage "X"/);
  assert.throws(() => f({ type: '1' }), /ligne 2.*type/);
  assert.throws(() => f({ len: 'ab' }), /ligne 2.*longueur/);
  assert.throws(() => f({ col: '' }), /ligne 2.*trop courte.*ligne et colonne/);
  assert.throws(() => f({ col: '+1' }), /ligne 2.*positionnement relatif/);
});

test('erreur : format sans nom, colonne 17 inconnue, zone hors format', () => {
  assert.throws(() => parse(L({ rec: 1 })), /ligne 1.*trop courte.*nom du format/);
  assert.throws(() => parse(F1.replace(' R ', ' S ')), /ligne 1.*colonne 17/);
  assert.throws(() => parse(L({ name: 'A1', len: 1, type: 'A', usage: 'O' })), /ligne 1.*hors d'un format/);
});

test('erreur : littéral non fermé, apostrophe orpheline, parenthèses, constante sans littéral', () => {
  assert.throws(() => parse(F1, L({ row: 1, col: 1, area: "'abc" })), /ligne 2.*littéral non fermé/);
  assert.throws(() => parse(F1, L({ area: "'abc'" })), /ligne 2.*apostrophe orpheline/);
  assert.throws(() => parse(F1, L({ area: "COLOR'" })), /ligne 2.*apostrophe orpheline/);
  assert.throws(() => parse(F1, L({ area: 'DSPATR(RI' })), /ligne 2.*parenthèse non fermée/);
  assert.throws(() => parse(F1, L({ area: 'RI)' })), /ligne 2.*parenthèse fermante/);
  assert.throws(() => parse(F1, L({ row: 1, col: 1 })), /ligne 2.*littéral attendu/);
});

test('erreur : continuation sans suite, ou suite non blanche', () => {
  assert.throws(() => parse(F1, L({ row: 1, col: 1, area: "'abc -" })), /ligne 2.*continuation sans suite/);
  assert.throws(() => parse(F1, L({ area: 'DSPATR(RI +' }), '     A* x'), /ligne 2.*continuation sans suite/);
  assert.throws(() => parse(F1, L({ area: 'DSPATR(RI +' }), L({ name: 'Z', area: 'PC)' })), /ligne 3.*continuation/);
});

test('erreur : tabulation en colonnes refusée', () => {
  assert.throws(() => parse('\tA  R F1'), /ligne 1.*tabulation.*colonnes 1-44/);
});

test('erreur : colonne 7 (ET/OU) non supportée', () => {
  assert.throws(() => parse(F1, L({ area: 'OVERLAY' }).replace('A ', 'AO')), /ligne 2.*colonne 7/);
});

test('zone système positionnée sans nom ni littéral : field sans nom', () => {
  const [, d, t, u] = parse(F1,
    L({ row: 1, col: 71, area: 'DATE EDTCDE(Y)' }),
    L({ row: 2, col: 71, area: 'TIME' }),
    L({ row: 3, col: 71, area: 'USER' }),
    L({ cond: ['40'], area: 'DSPATR(HI)' }));
  assert.deepEqual([d.kind, d.name, d.row, d.col, d.text], ['field', undefined, 1, 71, undefined]);
  assert.deepEqual(d.keywords, [kw('DATE', undefined, 2), kw('EDTCDE', 'Y', 2)]);
  assert.deepEqual([t.kind, t.name, t.row, t.col], ['field', undefined, 2, 71]);
  assert.deepEqual(t.keywords, [kw('TIME', undefined, 3)]);
  assert.deepEqual(u.keywords, [kw('USER', undefined, 4), kw('DSPATR', 'HI', 5, [on(40)])]);
});

test('ligne positionnée sans nom, sans littéral ni mot-clé : erreur précise', () => {
  assert.throws(() => parse(F1, L({ row: 1, col: 71 })), /ligne 2.*littéral attendu/);
});

test('littéral ouvert continué par "-" intérieur au littéral', () => {
  const [, c] = parse(F1, L({ row: 22, col: 2, area: "'Options : 2=Modifier  4=Supprimer -" }), L({ area: "5=Afficher'" }));
  assert.equal(c.text, 'Options : 2=Modifier  4=Supprimer 5=Afficher');
  const [, d] = parse(F1, L({ row: 22, col: 2, area: "'Options : 2=Modifier -" }), L({ area: "  4=Supprimer'" }));
  assert.equal(d.text, 'Options : 2=Modifier   4=Supprimer');
});

test('littéral d\'un seul blanc, zone R sans longueur, zone H complète, commentaires et vides', () => {
  const items = parse(F1, '', '     A*=====', L({ row: 1, col: 1, area: "' '" }), '',
    L({ name: 'P_X', ref: 1, usage: 'B', row: 5, col: 20, area: 'REFFLD(X)' }),
    L({ name: 'CSRRN', len: 5, type: 'S', dec: 0, usage: 'H' }));
  assert.equal(items[1].text, ' ');
  assert.deepEqual([items[2].name, items[2].referenced, items[2].length, items[2].type, items[2].usage], ['P_X', true, undefined, undefined, 'B']);
  assert.deepEqual([items[3].name, items[3].length, items[3].type, items[3].decimals, items[3].usage, items[3].row], ['CSRRN', 5, 'S', 0, 'H', undefined]);
});

test('mot-clé de fichier avec littéral dans les arguments', () => {
  const [f] = parse(L({ area: "CA03(03 'F3=Quitter')" }), F1);
  assert.deepEqual([f.kind, f.keywords], ['file', [kw('CA03', "03 'F3=Quitter'", 1)]]);
});

test('zone mots-clés au-delà de la colonne 80 : aucune troncature', () => {
  const title = "WDWTITLE((*TEXT ' TITRE LONG POUR DEPASSER LA COLONNE 80 ') +";
  assert.ok(L({ area: title }).length > 80);
  const items = parse(F1, L({ area: title }), L({ area: '(*COLOR YLW))' }));
  assert.deepEqual(items[0].keywords, [kw('WDWTITLE', "(*TEXT ' TITRE LONG POUR DEPASSER LA COLONNE 80 ') (*COLOR YLW)", 2)]);
  const long = 'x'.repeat(60);
  const [, c] = parse(F1, L({ row: 1, col: 1, area: `'${long}'` }));
  assert.equal(c.text, long);
});

test('parenthèses imbriquées sur deux lignes "+", plusieurs mots-clés par ligne', () => {
  const [r] = parse(F1, L({ area: 'WDWBORDER((*COLOR BLU) +' }), L({ area: '(*DSPATR (RI HI)))  OVERLAY' }));
  assert.deepEqual(r.keywords, [kw('WDWBORDER', '(*COLOR BLU) (*DSPATR (RI HI))', 2), kw('OVERLAY', undefined, 3)]);
  const [s] = parse(F1, L({ area: 'OVERLAY WDWTITLE((*TEXT ' + "'A') +" }), L({ area: '(*COLOR WHT)) PUTOVR' }));
  assert.deepEqual(s.keywords.map(k => k.name), ['OVERLAY', 'WDWTITLE', 'PUTOVR']);
  assert.equal(s.keywords[1].args, "(*TEXT 'A') (*COLOR WHT)");
});

test('SFLEND conditionné puis SFLCSRRRN non conditionné', () => {
  const [, r] = parse(F1, L({ rec: 1, name: 'CTL' }), L({ cond: ['53'], area: 'SFLEND(*MORE)' }), L({ area: 'SFLCSRRRN(&CSRRN)' }));
  assert.deepEqual(r.keywords, [kw('SFLEND', '*MORE', 3, [on(53)]), kw('SFLCSRRRN', '&CSRRN', 4)]);
});

test('format sans zones suivi d\'un autre format', () => {
  const items = parse(L({ rec: 1, name: 'A1' }), L({ area: 'OVERLAY' }), L({ rec: 1, name: 'A2' }), L({ row: 1, col: 1, area: "'x'" }));
  assert.deepEqual(items.map(i => [i.kind, i.name ?? i.text, i.keywords.length]), [['record', 'A1', 1], ['record', 'A2', 0], ['constant', 'x', 0]]);
});
