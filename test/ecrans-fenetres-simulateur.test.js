// Ecrans : le simulateur empile les fenêtres (écran dessous, coordonnées d'écran, saisie limitée à la fenêtre)
const test = require('node:test');
const assert = require('node:assert/strict');
const { runScreens, displaysFrom } = require('./helpers');

const f = (name, type, row, col, usage = 'B') => ({ name, usage, type, row, col });
const DISPLAYS = () => displaysFrom({
  ECRAN: {
    formats: {
      LISTCLI: { fields: [f('CLIENT', 'char(10)', 3, 5)], constants: [{ row: 1, col: 2, text: 'Liste' }] },
      POPUP: {
        window: { row: 5, col: 10, height: 8, width: 40, title: 'Choix' },
        fields: [f('CHOIX', 'char(2)', 2, 4)], constants: [{ row: 1, col: 3, text: 'Votre choix' }],
      },
      POPUP2: { window: { row: 8, col: 20, height: 4, width: 20 }, fields: [f('CONF', 'char(1)', 1, 1)] },
      PLEIN: { fields: [f('AUTRE', 'char(5)', 2, 2)] },
      SUPERPO: { overlay: true, fields: [f('ZONE', 'char(5)', 20, 2)] },
      AIDE: { window: { row: 5, col: 10, height: 8, width: 40 }, assume: true, fields: [], constants: [{ row: 1, col: 1, text: 'Aide' }] },
    },
  },
});
const go = (code, inputs) => runScreens(`dcl-f ecran workstn; ${code}`, DISPLAYS(), inputs);

test('EXFMT d\'une fenêtre sur un écran liste : window et underlying', () => {
  const { shown } = go('exfmt listcli; exfmt popup;', [{ format: 'LISTCLI' }, { format: 'POPUP' }]);
  const screen = shown[shown.length - 1];
  assert.equal(screen.format, 'POPUP');
  assert.deepEqual(screen.window, { row: 5, col: 10, height: 8, width: 40, title: 'Choix' });
  assert.equal(screen.underlying.format, 'LISTCLI');
  assert.equal(screen.underlying.window, undefined);
  assert.equal(screen.underlying.underlying, undefined);
});

test('zones et constantes d\'une fenêtre en coordonnées d\'écran', () => {
  const { shown } = go('exfmt popup;', [{ format: 'POPUP' }]);
  const screen = shown[0];
  assert.equal(screen.fields[0].row, 6);
  assert.equal(screen.fields[0].col, 13);
  assert.deepEqual(screen.constants, [{ row: 5, col: 12, text: 'Votre choix' }]);
  assert.equal(screen.underlying, undefined);
});

test('saisie scriptée d\'une zone de la fenêtre acceptée', () => {
  const { output } = go('exfmt listcli; exfmt popup; dsply choix;', [{ format: 'LISTCLI' }, { format: 'POPUP', fields: { CHOIX: '07' } }]);
  assert.deepEqual(output, ['07']);
});

test('saisie scriptée d\'une zone du format dessous : refusée avec le nom et « dessous »', () => {
  assert.throws(() => go('exfmt listcli; exfmt popup;', [{ format: 'LISTCLI' }, { format: 'POPUP', fields: { CLIENT: 'X' } }]),
    /CLIENT.*dessous/);
});

test('deux fenêtres empilées : underlying.underlying', () => {
  const { shown } = go('exfmt listcli; write popup; exfmt popup2;', [{ format: 'LISTCLI' }, { format: 'POPUP2' }]);
  const screen = shown[shown.length - 1];
  assert.equal(screen.format, 'POPUP2');
  assert.equal(screen.underlying.format, 'POPUP');
  assert.equal(screen.underlying.underlying.format, 'LISTCLI');
});

test('WRITE d\'un format plein écran après une fenêtre : pile vidée', () => {
  const { shown } = go('exfmt listcli; write popup; write plein;', [{ format: 'LISTCLI' }]);
  const screen = shown[shown.length - 1];
  assert.equal(screen.format, 'PLEIN');
  assert.deepEqual(screen.formats, ['PLEIN']);
  assert.equal(screen.underlying, undefined);
});

test('OVERLAY plein écran après une fenêtre : fenêtres fermées', () => {
  const { shown } = go('exfmt listcli; write popup; write superpo;', [{ format: 'LISTCLI' }]);
  const screen = shown[shown.length - 1];
  assert.deepEqual(screen.formats, ['LISTCLI', 'SUPERPO']);
  assert.equal(screen.window, undefined);
  assert.equal(screen.underlying, undefined);
});

test('WRITE d\'un format ASSUME : rien ne change, pas d\'affichage', () => {
  const { shown } = go('exfmt listcli; write popup; write aide;', [{ format: 'LISTCLI' }]);
  assert.equal(shown.length, 2);
  assert.equal(shown[1].format, 'POPUP');
});

test('saisie sur une zone d\'un format dessous un OVERLAY (sans fenêtre) : pas de libellé « fenêtre »', () => {
  assert.throws(() => go('write listcli; exfmt superpo;', [{ format: 'SUPERPO', fields: { CLIENT: 'X' } }]),
    e => /Zone CLIENT inconnue ou non affichée/.test(e.message) && !/fenêtre/.test(e.message));
});

test('READ d\'un format caché sous une fenêtre : refusé explicitement', () => {
  assert.throws(() => go('exfmt listcli; write popup; read listcli;', [{ format: 'LISTCLI' }, { format: 'LISTCLI' }]),
    /READ LISTCLI : le format POPUP est une fenêtre affichée au-dessus/);
});
