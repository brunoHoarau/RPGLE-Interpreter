// Ecrans : displays.json : fenêtres, attributs, ASSUME et USRRSTDSP
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { normalizeDisplays } = require(path.join(__dirname, '..', 'out', 'screens', 'definition'));

const load = format => normalizeDisplays({ CLIENTS: { formats: { POPUP: format } } }, 'displays.json').CLIENTS.formats.POPUP;
const win = (extra = {}) => ({ row: 5, col: 10, height: 8, width: 40, ...extra });
const out = (name, row, col, type = 'char(10)', extra = {}) => ({ name, usage: 'O', type, row, col, ...extra });

test('fenêtre valide : champs normalisés, défauts', () => {
  const f = load({ window: win({ title: 'Choix', border: { color: 'BLU', attributes: ['HI'] } }), fields: [] });
  assert.deepEqual(f.window, { row: 5, col: 10, height: 8, width: 40, title: 'Choix', border: { color: 'BLU', attributes: ['HI'] }, noMsgLine: false });
  assert.equal(f.assume, false);
  assert.equal(f.userRestore, false);
  assert.equal(load({ fields: [] }).window, undefined);
  assert.equal(load({ window: win({ noMsgLine: true }) }).window.noMsgLine, true);
});

test('fenêtre sortant de l\'écran 24x80 refusée', () => {
  assert.throws(() => load({ window: win({ row: 20 }) }), /fenêtre.*sort de l'écran/);
  assert.throws(() => load({ window: win({ col: 50 }) }), /fenêtre.*sort de l'écran/);
  assert.doesNotThrow(() => load({ window: win({ row: 17, col: 41 }) }));
});

test('fenêtre mal formée refusée', () => {
  assert.throws(() => load({ window: win({ height: 'x' }) }), /"height".*entier/);
  assert.throws(() => load({ window: win({ width: 0 }) }), /"width".*entier/);
  assert.throws(() => load({ window: 'POPUP' }), /"window" doit être un objet/);
  assert.throws(() => load({ window: win({ title: 3 }) }), /"title" doit être un texte/);
  assert.throws(() => load({ window: win({ noMsgLine: 'oui' }) }), /"noMsgLine" doit être vrai ou faux/);
  assert.throws(() => load({ window: win({ border: { attributes: 'HI' } }) }), /attributes" doit être une liste de textes/);
});

test('zone d\'une fenêtre : position relative à la fenêtre', () => {
  const f = load({ window: win(), fields: [out('NOM', 8, 31), out('CITY', 1, 1)] });
  assert.equal(f.fields[0].row, 8);
  assert.throws(() => load({ window: win(), fields: [out('NOM', 9, 1)] }), /zone 'NOM'.*sort/);
  assert.throws(() => load({ window: win(), fields: [out('NOM', 1, 32)] }), /zone 'NOM'.*sort/);
  assert.throws(() => load({ window: win(), constants: [{ row: 1, col: 38, text: 'abcde' }] }), /constante.*sort/);
});

test('format plein écran : zone jusqu\'au bord de l\'écran', () => {
  assert.doesNotThrow(() => load({ fields: [out('NOM', 24, 71)] }));
  assert.throws(() => load({ fields: [out('NOM', 25, 1)] }), /zone 'NOM'.*sort/);
});

test('attributes conditionnés sur zone et constante', () => {
  const attrs = [{ attributes: ['HI', 'RI'], color: 'RED', if: '31 N32' }, { attributes: ['UL'] }];
  const f = load({ constants: [{ row: 1, col: 1, text: 'T', attributes: attrs }], fields: [out('NOM', 2, 1, 'char(10)', { attributes: attrs })] });
  const expected = [
    { attributes: ['HI', 'RI'], color: 'RED', condition: [{ indicator: 31, negated: false }, { indicator: 32, negated: true }] },
    { attributes: ['UL'], color: undefined, condition: undefined },
  ];
  assert.deepEqual(f.fields[0].attributes, expected);
  assert.deepEqual(f.constants[0].attributes, expected);
  assert.equal(load({ fields: [out('NOM', 2, 1)] }).fields[0].attributes, undefined);
});

test('attributes mal formés refusés', () => {
  const bad = a => () => load({ fields: [out('NOM', 2, 1, 'char(10)', { attributes: a })] });
  assert.throws(bad('HI'), /zone 'NOM'.*"attributes" doit être une liste/);
  assert.throws(bad([{ attributes: 'HI' }]), /attributes" doit être une liste de textes/);
  assert.throws(bad([{ attributes: ['HI'], color: 3 }]), /"color" doit être un texte/);
  assert.throws(bad([{ attributes: ['HI'], if: '1x' }]), /"if" mal formé/);
  assert.throws(() => load({ constants: [{ row: 1, col: 1, text: 'T', attributes: [3] }] }), /constante.*un objet/);
});

test('ASSUME et USRRSTDSP', () => {
  const f = load({ assume: true, userRestore: true, constants: [{ row: 1, col: 1, text: ' ' }], fields: [out('NOM', 2, 1), { name: 'H1', usage: 'H', type: 'char(1)' }] });
  assert.equal(f.assume, true);
  assert.equal(f.userRestore, true);
  assert.throws(() => load({ assume: true, fields: [out('NOM', 2, 1, 'char(10)', { usage: 'I' })] }), /zone 'NOM' : un format ASSUME.*saisie/);
  assert.throws(() => load({ assume: true, fields: [out('NOM', 2, 1, 'char(10)', { usage: 'B' })] }), /zone 'NOM' : un format ASSUME.*saisie/);
  assert.throws(() => load({ assume: 1 }), /"assume" doit être vrai ou faux/);
  assert.throws(() => load({ userRestore: 'x' }), /"userRestore" doit être vrai ou faux/);
});

test('border mal formé refusé', () => {
  assert.throws(() => load({ window: win({ border: 'BLU' }) }), /"border" doit être un objet/);
  assert.throws(() => load({ window: win({ border: { color: 3 } }) }), /"border.color" doit être un texte/);
});
