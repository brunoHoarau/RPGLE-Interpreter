// Ecrans : un sous-fichier dans une fenêtre (contrôle SFLCTL portant window) ; écran liste dessous
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { displaysFrom } = require('./helpers');
const area = require(path.join(__dirname, '..', 'out', 'screens', 'area'));
const { ScreenSimulator } = require(path.join(__dirname, '..', 'out', 'screens', 'simulator'));
const { ScriptedTerminal } = require(path.join(__dirname, '..', 'out', 'screens', 'scripted-terminal'));

const none = '0'.repeat(99);
const withInd = (...ns) => { const a = none.split(''); ns.forEach(n => { a[n - 1] = '1'; }); return a.join(''); };
const F = (name, type, row, col, usage = 'B') => ({ name, usage, type, row, col });
// Positions de SELCLI : relatives à la fenêtre de son contrôle
const SEL = [F('SEL', 'char(1)', 3, 2), F('CODE', 'char(6)', 3, 5, 'O')];
const LST = [F('OPT', 'char(1)', 6, 3), F('NUM', 'char(6)', 6, 6, 'O')];
const DEFS = ({ window = { row: 5, col: 10, height: 10, width: 50, title: 'Choix' }, page = 5 } = {}) => displaysFrom({ ECRAN: { formats: {
  LSTCLI: { subfile: {}, fields: LST },
  LISTCTL: { control: { subfile: 'LSTCLI', size: 20, page: 3, display: '32', end: { if: '90', text: '*MORE' } }, fields: [F('FILTRE', 'char(2)', 3, 3)] },
  SELCLI: { subfile: {}, fields: SEL },
  SELCTL: {
    window, control: { subfile: 'SELCLI', size: 20, page, display: '32', displayControl: null, end: { if: '90', text: '*MORE' } },
    constants: [{ row: 1, col: 2, text: 'Clients' }, { row: 2, col: 2, text: 'Opt Code' }], fields: [],
  },
  POPUP: { window: { row: 5, col: 10, height: 4, width: 20 }, fields: [] },
} } }).ECRAN;
const blanks = (definition, format) => area.encodeArea(definition.formats[format].fields, new Map(definition.formats[format].fields.map(f => [f.name, ''])));
const setup = (script, over) => {
  const definition = DEFS(over);
  const terminal = new ScriptedTerminal(script);
  const sim = new ScreenSimulator('ECRAN', definition, terminal);
  const call = (option, extra = {}) => {
    const p = { option, status: '0', error: 0, area: '', format: 'SELCLI', indicators: none, ...extra };
    sim.call(p);
    return p;
  };
  const load = (format, fields, n, prefix) => {
    for (let i = 1; i <= n; i++) call('SW', { format, rrn: i, area: area.encodeArea(definition.formats[format].fields, new Map(fields(`${prefix}${i}`))) });
  };
  load('SELCLI', code => [['SEL', ''], ['CODE', code]], 4, 'C');
  load('LSTCLI', num => [['OPT', ''], ['NUM', num]], 5, 'N');
  const show = (format, ...ind) => call('W', { format, area: blanks(definition, format), indicators: withInd(...ind) });
  const read = format => call('R', { format, area: blanks(definition, format) });
  return { definition, terminal, call, show, read };
};
const shown = s => s.terminal.shown[s.terminal.shown.length - 1];

test('contrôle de fenêtre : lignes de la page en coordonnées d\'écran', () => {
  const s = setup([]);
  s.show('SELCTL', 32);
  const screen = shown(s);
  assert.deepEqual(screen.window, { row: 5, col: 10, height: 10, width: 50, title: 'Choix' });
  assert.deepEqual(screen.subfile.rows.map(r => r.rrn), [1, 2, 3, 4]);
  // ligne relative 3 + k, fenêtre en (5, 10) : écran ligne 7 + k, colonnes 11 et 14
  assert.deepEqual(screen.subfile.rows[0].fields.map(f => [f.name, f.row, f.col]), [['SEL', 7, 11], ['CODE', 7, 14]]);
  assert.deepEqual(screen.subfile.rows[2].fields.map(f => f.row), [9, 9]);
  assert.deepEqual(screen.constants.map(c => [c.row, c.col]), [[5, 11], [6, 11]]);
});

test('SFLEND affiché dans la fenêtre', () => {
  const s = setup([]);
  s.show('SELCTL', 32);
  assert.equal(shown(s).subfile.end, undefined);   // 90 faux
  s.show('SELCTL', 32, 90);
  assert.equal(shown(s).subfile.end, 'Fin');
  assert.equal(shown(s).window.row, 5);
});

test('saisie lines/where + READC dans la fenêtre', () => {
  const s = setup([{ format: 'SELCTL', lines: [{ where: { CODE: 'C3' }, fields: { SEL: '1' } }] }]);
  s.show('SELCTL', 32);
  s.read('SELCTL');
  const c = s.call('SR');
  assert.equal(c.status, '0');
  assert.equal(c.rrn, 3);
  assert.equal(s.call('SR').status, '1');
});

test('CHAIN et UPDATE du sous-fichier de la fenêtre', () => {
  const s = setup([]);
  assert.equal(s.call('SC', { rrn: 2 }).status, '0');
  const fields = s.definition.formats.SELCLI.fields;
  s.call('SU', { rrn: 2, area: area.encodeArea(fields, new Map([['SEL', 'X'], ['CODE', 'CZ']])) });
  s.show('SELCTL', 32);
  assert.equal(shown(s).subfile.rows[1].fields[0].value, 'X');
});

test('fenêtre-sous-fichier sur un écran liste : l\'écran dessous reste intact', () => {
  const s = setup([]);
  s.show('LISTCTL', 32);
  const before = JSON.stringify(shown(s).subfile);
  s.show('SELCTL', 32);
  const screen = shown(s);
  assert.equal(screen.subfile.format, 'SELCLI');
  assert.equal(screen.underlying.format, 'LISTCTL');
  assert.equal(screen.underlying.subfile.format, 'LSTCLI');
  assert.equal(JSON.stringify(screen.underlying.subfile), before);
  assert.deepEqual(screen.underlying.subfile.rows[0].fields.map(f => f.row), [6, 6]);
});

test('saisie lines avec liste dessous : seul le sous-fichier de la fenêtre est ciblé', () => {
  const s = setup([{ format: 'SELCTL', lines: [{ where: { CODE: 'C2' }, fields: { SEL: '1' } }] }]);
  s.show('LISTCTL', 32);
  s.show('SELCTL', 32);
  s.read('SELCTL');
  assert.equal(s.call('SR').rrn, 2);
  assert.equal(s.call('SR').status, '1');
  assert.equal(s.call('SR', { format: 'LSTCLI' }).status, '1');   // la liste dessous n'a rien de modifié
});

test('lines visant le sous-fichier du dessous : erreur précise', () => {
  const s = setup([{ format: 'POPUP', lines: [{ where: { NUM: 'N2' }, fields: { OPT: '1' } }] }]);
  s.show('LISTCTL', 32);
  s.call('W', { format: 'POPUP', area: '', indicators: none });
  assert.throws(() => s.read('POPUP'), /"lines".*sous-fichier du dessous.*LSTCLI/);
});

test('SFLPAG trop grand pour la fenêtre : refus précis', () => {
  const win = height => ({ row: 5, col: 10, height, width: 50 });
  assert.doesNotThrow(() => DEFS({ window: win(8), page: 5 }));   // lignes 3 à 7, 2 lignes de constantes
  assert.throws(() => DEFS({ window: win(7), page: 6 }), /SFLPAG.*6 ligne\(s\).*fenêtre de 7 lignes/);
  assert.throws(() => DEFS({ window: win(20), page: 20 }), /SFLPAG/);
});

test('zone de l\'enregistrement hors de la largeur de la fenêtre : refus', () => {
  assert.throws(() => DEFS({ window: { row: 5, col: 10, height: 10, width: 9 } }), /zone 'CODE'.*fenêtre/);
});

test('fenêtre sur un format sous-fichier (enregistrement) refusée : elle se déclare sur le contrôle', () => {
  assert.throws(() => displaysFrom({ ECRAN: { formats: { SFL: { window: { row: 1, col: 1, height: 5, width: 20 }, subfile: {}, fields: [] } } } }),
    /fenêtre d'un sous-fichier se déclare sur le format contrôle/);
});
