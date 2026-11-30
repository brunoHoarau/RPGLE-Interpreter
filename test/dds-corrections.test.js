// DDS : refus des attributs à effet de comportement, numéros de ligne des erreurs d'import
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const out = path.join(__dirname, '..', 'out');
const { importDds } = require(path.join(out, 'dds', 'convert'));

const L = o => '     A ' + (o.cond || []).map(x => x.padStart(3)).join('').padEnd(9) + (o.rec ? 'R' : ' ') + ' ' +
  (o.name || '').padEnd(10) + (o.ref ? 'R' : ' ') + String(o.len ?? '').padStart(5) + (o.type || ' ') +
  String(o.dec ?? '').padStart(2) + (o.usage || ' ') + String(o.row ?? '').padStart(3) + String(o.col ?? '').padStart(3) + (o.area || '');
const src = (...lines) => lines.join('\n');
const KW = area => L({ area });
const REC = name => L({ rec: 1, name });
const resolve = () => undefined;
const imp = (source, resolver = resolve) => importDds(source, 'ECR', resolver, 'ecr.dspf');
const FLD = (area, o = {}) => L({ name: 'A', len: 5, type: 'A', usage: 'O', row: 2, col: 2, area, ...o });

test('DSPATR : HI RI UL BL CS PC ND cosmétiques acceptés', () => {
  const f = imp(src(REC('F1'), FLD('DSPATR(HI RI UL BL CS PC ND)'))).ECR.formats.F1;
  assert.deepEqual(f.fields[0].attributes[0].attributes, ['HI', 'RI', 'UL', 'BL', 'CS', 'PC', 'ND']);
});

test('DSPATR(PR) et DSPATR(MDT) refusés (comportement), valeur inconnue refusée', () => {
  const f = area => () => imp(src(REC('F1'), FLD(area)));
  assert.throws(f('DSPATR(PR)'), /DSPATR\(PR\) : non géré, change le comportement de la zone \(format F1, ligne 2\)/);
  assert.throws(f('DSPATR(HI MDT)'), /DSPATR\(MDT\) : non géré, change le comportement de la zone \(format F1, ligne 2\)/);
  assert.throws(f('DSPATR(ZZ)'), /DSPATR\(ZZ\) : valeur inconnue, seuls HI RI UL BL CS PC ND sont gérés \(format F1, ligne 2\)/);
});

test('REFFLD vers une colonne de type non supporté : zone, format et ligne cités', () => {
  const bad = () => { throw new Error('type de colonne DATE non supporté pour une zone écran (REFFLD)'); };
  assert.throws(() => imp(src(REC('F1'), L({ name: 'CLIID', ref: 1, usage: 'O', row: 2, col: 2, area: 'REFFLD(CLIID CLIENTS)' })), bad),
    /zone CLIID du format F1 \(ligne 2\) : type de colonne DATE non supporté/);
});

test('erreurs de normalisation : la ligne DDS du format ou de la zone est ajoutée', () => {
  assert.throws(() => imp(src(REC('W'), KW('WINDOW(20 70 10 30)'), FLD('', { row: 1, col: 1 }))),
    /fenêtre \(20, 70\).*\(source DDS ecr\.dspf, ligne 1\)/);
  assert.throws(() => imp(src(REC('F1'), FLD('', { row: 2, col: 79, len: 9 }))), /zone 'A' : la position.*\(source DDS ecr\.dspf, ligne 2\)/);
});

test('lc sur numérique, SFLPAG qui ne tient pas : ligne de la zone ou du format', () => {
  assert.throws(() => imp(src(REC('F1'), FLD('CHECK(LC)', { type: 'S' }))), /"lc" n'est permis.*\(source DDS ecr\.dspf, ligne 2\)/);
  assert.throws(() => imp(src(REC('S1'), KW('SFL'), FLD(''), REC('C'), KW('SFLCTL(S1)'), KW('SFLSIZ(50)'), KW('SFLPAG(30)'))),
    /ne tient pas dans les 24 lignes.*\(source DDS ecr\.dspf, ligne 4\)/);
});

test('WINDOW, WDWBORDER, WDWTITLE répétés : refusés', () => {
  assert.throws(() => imp(src(REC('W'), KW('WINDOW(2 3 10 30)'), KW('WINDOW(2 3 10 30)'))), /WINDOW déclaré deux fois \(format W, ligne 3\)/);
  assert.throws(() => imp(src(REC('W'), KW('WINDOW(2 3 10 30)'), KW('WDWBORDER((*COLOR RED))'), KW('WDWBORDER((*COLOR RED))'))), /WDWBORDER déclaré deux fois/);
  assert.throws(() => imp(src(REC('W'), KW('WINDOW(2 3 10 30)'), KW("WDWTITLE((*TEXT 'A'))"), KW("WDWTITLE((*TEXT 'B'))"))), /WDWTITLE déclaré deux fois/);
});
