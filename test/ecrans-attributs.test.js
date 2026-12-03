// Attributs d'affichage (COLOR, DSPATR) : résolus selon les indicateurs et transmis au panneau dans l'écran
const test = require('node:test');
const assert = require('node:assert/strict');
const { displaysFrom } = require('./helpers');
const { shownConstants, shownFields } = require('../out/screens/composition');
const { windowOf } = require('../out/screens/window');

const make = format => displaysFrom({ ECRAN: { formats: { F: format } } }).ECRAN.formats.F;
const flags = (...on) => { const a = new Array(100).fill(false); for (const n of on) a[n] = true; return a; };

test('constante : couleur et DSPATR, entrées conditionnées par indicateur', () => {
  const d = make({ constants: [
    { row: 1, col: 2, text: 'TITRE', attributes: [{ attributes: ['HI'], color: 'BLU' }, { attributes: ['RI'], color: 'RED', if: '30' }] },
    { row: 2, col: 2, text: 'SIMPLE' },
  ], fields: [] });
  assert.deepEqual(shownConstants(d, flags()), [{ row: 1, col: 2, text: 'TITRE', style: { color: 'BLU', attrs: ['HI'] } }, { row: 2, col: 2, text: 'SIMPLE' }]);
  assert.deepEqual(shownConstants(d, flags(30))[0].style, { color: 'RED', attrs: ['HI', 'RI'] });
});

test('zone : style sans couleur, couleur seule, aucun attribut', () => {
  const F = (name, extra = {}) => ({ name, usage: 'B', type: 'char(3)', row: 3, col: 5, ...extra });
  const d = make({ constants: [], fields: [F('A', { attributes: [{ attributes: ['UL', 'CS'] }] }), F('B', { attributes: [{ attributes: [], color: 'TRQ' }] }), F('C')] });
  const [a, b, c] = shownFields(d, new Map([['A', 'x'], ['B', 'y'], ['C', 'z']]), flags());
  assert.deepEqual(a.style, { attrs: ['UL', 'CS'] });
  assert.deepEqual(b.style, { color: 'TRQ' });
  assert.equal('style' in c, false);
});

test('fenêtre : la couleur et les attributs de la bordure sont transmis', () => {
  const d = make({ window: { row: 5, col: 10, height: 4, width: 20, title: 'Choix', border: { color: 'BLU', attributes: ['HI'] } }, fields: [] });
  assert.deepEqual(windowOf(d), { row: 5, col: 10, height: 4, width: 20, title: 'Choix', border: { color: 'BLU', attrs: ['HI'] } });
  const sans = make({ window: { row: 5, col: 10, height: 4, width: 20 }, fields: [] });
  assert.equal('border' in windowOf(sans), false);
});
