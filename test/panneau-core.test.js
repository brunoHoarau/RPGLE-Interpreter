// Panneau 5b : cœur de la page (modèle de grille, Tab, touches, saisies), sans DOM
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const core = require(path.join(__dirname, '..', 'media', 'panel-core.js'));

const f = (name, row, col, length, usage = 'B', value = ' '.repeat(length), numeric = false) => ({ name, row, col, length, usage, numeric, value });
const SCREEN = () => ({
  file: 'ECRAN', format: 'CTL1', formats: ['BAS1', 'CTL1'],
  fields: [f('QTE', 4, 10, 5, 'B', '00012', true), f('CODE', 3, 10, 6, 'B', 'AB    '), f('LIB', 5, 10, 8, 'O', '<b>&é   ')],
  constants: [{ row: 1, col: 2, text: '<b>&é' }, { row: 23, col: 2, text: 'F3=Sortie' }],
  message: 'Erreur de saisie',
  subfile: {
    format: 'SFL1', folded: false, end: 'A suivre...', loaded: [],
    rows: [
      { rrn: 7, fields: [f('OPT', 7, 3, 1), f('NOM', 7, 7, 6, 'O', 'A001  ')] },
      { rrn: 8, fields: [f('OPT', 8, 3, 1), f('NOM', 8, 7, 6, 'O', 'A002  ')] },
    ],
  },
});

test('buildModel : cellules (constantes, zones O, fin de sous-fichier) et zones de saisie triées', () => {
  const m = core.buildModel(SCREEN());
  assert.deepEqual(m.cells.find(c => c.row === 1), { row: 1, col: 2, text: '<b>&é' });          // texte conservé tel quel
  assert.deepEqual(m.cells.find(c => c.row === 5), { row: 5, col: 10, text: '<b>&é   ' });
  assert.deepEqual(m.cells.find(c => c.row === 7), { row: 7, col: 7, text: 'A001  ' });
  assert.deepEqual(m.cells.find(c => c.text === 'A suivre...'), { row: 9, col: 69, text: 'A suivre...' });
  assert.deepEqual(m.inputs.map(i => i.id), ['CODE', 'QTE', '7:OPT', '8:OPT']);
  assert.deepEqual(m.inputs[2], { id: '7:OPT', name: 'OPT', rrn: 7, row: 7, col: 3, length: 1, numeric: false, value: ' ' });
  assert.equal(m.inputs[1].numeric, true);
  assert.equal(m.message, 'Erreur de saisie');
});

test('buildModel : écran sans sous-fichier ni message', () => {
  const s = SCREEN();
  delete s.subfile;
  delete s.message;
  const m = core.buildModel(s);
  assert.deepEqual(m.inputs.map(i => i.id), ['CODE', 'QTE']);
  assert.equal(m.message, undefined);
});

test('nextInput : Tab et Maj+Tab, cyclique', () => {
  const m = core.buildModel(SCREEN());
  assert.equal(core.nextInput(m, 'CODE', false), 'QTE');
  assert.equal(core.nextInput(m, '8:OPT', false), 'CODE');
  assert.equal(core.nextInput(m, 'CODE', true), '8:OPT');
  assert.equal(core.nextInput(m, undefined, false), 'CODE');
  assert.equal(core.nextInput(m, undefined, true), '8:OPT');
  assert.equal(core.nextInput({ inputs: [] }, undefined, false), undefined);
});

test('keyFor : Entrée, F1-F12, Maj+F -> F13-F24, PageUp/PageDown, autres ignorées', () => {
  assert.equal(core.keyFor({ key: 'Enter', shiftKey: false }), 'ENTER');
  assert.equal(core.keyFor({ key: 'F1', shiftKey: false }), 'F1');
  assert.equal(core.keyFor({ key: 'F12', shiftKey: false }), 'F12');
  assert.equal(core.keyFor({ key: 'F1', shiftKey: true }), 'F13');
  assert.equal(core.keyFor({ key: 'F12', shiftKey: true }), 'F24');
  assert.equal(core.keyFor({ key: 'PageUp', shiftKey: false }), 'PAGEUP');
  assert.equal(core.keyFor({ key: 'PageDown', shiftKey: false }), 'PAGEDOWN');
  for (const key of ['Escape', 'a', 'Tab', 'F13']) assert.equal(core.keyFor({ key, shiftKey: false }), undefined, key);
});

test('filterNumeric : chiffres, signe en tête, un seul séparateur', () => {
  assert.equal(core.filterNumeric('1a2-3,4.5'), '123,45');
  assert.equal(core.filterNumeric('-5'), '-5');
  assert.equal(core.filterNumeric('5-'), '5');
  assert.equal(core.filterNumeric('1,2,3'), '1,23');
  assert.equal(core.filterNumeric('abc'), '');
});

test('collectInput : zones modifiées seulement ; ligne tapée dans lines avec son rang', () => {
  const m = core.buildModel(SCREEN());
  const typed = new Map([['CODE', 'xy'], ['8:OPT', '2']]);
  assert.deepEqual(core.collectInput(m, typed, 'ENTER'), { key: 'ENTER', fields: { CODE: 'xy' }, lines: [{ rrn: 8, fields: { OPT: '2' } }] });
  assert.deepEqual(core.collectInput(m, new Map(), 'F3'), { key: 'F3', fields: {} });
  const same = core.collectInput(m, new Map([['7:OPT', ' ']]), 'PAGEDOWN');           // ligne touchée sans changement : envoyée quand même
  assert.deepEqual(same.lines, [{ rrn: 7, fields: { OPT: ' ' } }]);
  const two = core.collectInput(m, new Map([['8:OPT', '4'], ['7:OPT', '1']]), 'ENTER');
  assert.deepEqual(two.lines.map(l => l.rrn), [7, 8]);
});

test('buildModel : fenêtre = positions d’écran conservées, cadre, écran dessous figé', () => {
  const below = { file: 'E', format: 'LISTE', fields: [f('NOM', 3, 2, 4, 'B')], constants: [{ row: 1, col: 1, text: 'Liste' }] };
  const win = { file: 'E', format: 'POP', window: { row: 5, col: 10, height: 4, width: 20, title: 'Choix' }, underlying: below,
    fields: [f('CONF', 6, 12, 1)], constants: [{ row: 5, col: 10, text: 'Ok ?' }] };
  const m = core.buildModel(win);
  assert.deepEqual(m.box, { row: 5, col: 10, height: 4, width: 20, title: 'Choix' });
  assert.deepEqual(m.cells, [{ row: 5, col: 10, text: 'Ok ?' }]);
  assert.deepEqual(m.inputs.map(i => [i.id, i.row, i.col]), [['CONF', 6, 12]]);
  assert.deepEqual(m.under.cells, [{ row: 1, col: 1, text: 'Liste' }]);
  assert.equal(m.under.inputs.length, 1);   // présent dans le modèle du dessous mais jamais rendu saisissable
  assert.equal(core.buildModel(below).box, undefined);
});

test('buildModel : message ERRMSG (premier) en ligne 24 ; l\'erreur de saisie reste prioritaire', () => {
  const s = SCREEN();
  delete s.message;
  s.errors = ['Code inconnu', 'Autre'];
  assert.equal(core.buildModel(s).message, 'Code inconnu');
  s.message = 'Erreur de saisie';
  assert.equal(core.buildModel(s).message, 'Erreur de saisie');
});

test('cursorFor : ligne et colonne du curseur (1-based) dans la zone focalisée, décalage borné à la zone', () => {
  const m = core.buildModel(SCREEN());
  assert.deepEqual(core.cursorFor(m, 'CODE', 0), { row: 3, col: 10 });
  assert.deepEqual(core.cursorFor(m, 'CODE', 2), { row: 3, col: 12 });
  assert.deepEqual(core.cursorFor(m, 'CODE', 6), { row: 3, col: 15 });     // curseur après le dernier caractère : reste dans la zone
  assert.deepEqual(core.cursorFor(m, '8:OPT', 0), { row: 8, col: 3 });
  assert.equal(core.cursorFor(m, 'INCONNU', 0), undefined);
  assert.equal(core.cursorFor(m, undefined, 0), undefined);
});

test('cursorFor : zone d’une fenêtre en position absolue', () => {
  const screen = { ...SCREEN(), window: { row: 5, col: 10, height: 8, width: 30 }, subfile: undefined,
    fields: [f('CODE', 6, 14, 6)] };
  assert.deepEqual(core.cursorFor(core.buildModel(screen), 'CODE', 1), { row: 6, col: 15 });
});

test('collectInput : le curseur fourni est joint à la saisie', () => {
  const m = core.buildModel(SCREEN());
  assert.deepEqual(core.collectInput(m, new Map(), 'ENTER', { row: 3, col: 12 }), { key: 'ENTER', fields: {}, cursor: { row: 3, col: 12 } });
  assert.equal('cursor' in core.collectInput(m, new Map(), 'ENTER'), false);
});

test('buildModel : le style des constantes, zones de sortie, zones de saisie et du cadre est conservé', () => {
  const style = { color: 'RED', attrs: ['RI'] };
  const win = { file: 'E', format: 'POP', window: { row: 5, col: 10, height: 4, width: 20, border: { color: 'BLU' } },
    fields: [{ ...f('CONF', 6, 12, 1), style }, { ...f('LIB', 7, 12, 4, 'O', 'abcd'), style: { color: 'YLW' } }],
    constants: [{ row: 5, col: 10, text: 'Ok ?', style: { color: 'BLU', attrs: ['HI'] } }] };
  const m = core.buildModel(win);
  assert.deepEqual(m.cells, [{ row: 5, col: 10, text: 'Ok ?', style: { color: 'BLU', attrs: ['HI'] } }, { row: 7, col: 12, text: 'abcd', style: { color: 'YLW' } }]);
  assert.deepEqual(m.inputs[0].style, style);
  assert.deepEqual(m.box.border, { color: 'BLU' });
});
