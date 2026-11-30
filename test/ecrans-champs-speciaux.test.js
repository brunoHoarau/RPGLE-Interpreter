// Ecrans : VALUES, zones système DATE/TIME, SFLCSRRRN (cursorRrn) et SFLEND(*SCRBAR)
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { displaysFrom } = require('./helpers');
const area = require(path.join(__dirname, '..', 'out', 'screens', 'area'));
const { ScreenSimulator } = require(path.join(__dirname, '..', 'out', 'screens', 'simulator'));
const { ScriptedTerminal } = require(path.join(__dirname, '..', 'out', 'screens', 'scripted-terminal'));

const none = '0'.repeat(99);
const withInd = (...ns) => { const a = none.split(''); ns.forEach(n => { a[n - 1] = '1'; }); return a.join(''); };
const F = (name, type, row, usage = 'B', extra = {}) => ({ name, usage, type, row, col: 3, ...extra });
const make = fields => displaysFrom({ ECRAN: { formats: { FMTX: { fields } } } }).ECRAN;
const fail = (fields, fragment) => assert.throws(() => make(fields), err => err.message.includes(fragment), fragment);
const player = (definition, script, clock) => {
  const terminal = new ScriptedTerminal(script);
  const sim = new ScreenSimulator('ECRAN', definition, terminal, clock);
  const call = (option, format, extra = {}) => {
    const fields = definition.formats[format].fields;
    const blank = area.encodeArea(fields, new Map(fields.map(f => [f.name, f.type.typeName === 'zoned' ? 0 : ''])));
    const p = { option, status: '0', error: 0, area: blank, format, indicators: none, ...extra };
    sim.call(p);
    return p;
  };
  return { terminal, call };
};
const read = (s, definition) => area.decodeArea(definition.formats.FMTX.fields, s.call('R', 'FMTX').area);

test('VALUES : une valeur listée est acceptée', () => {
  const d = make([F('OPT', 'char(1)', 5, 'B', { values: ['', '2', '4'] })]);
  const s = player(d, [{ format: 'FMTX', fields: { OPT: '4' } }]);
  s.call('W', 'FMTX');
  assert.equal(read(s, d).get('OPT'), '4');
});

test('VALUES : une valeur hors liste réaffiche l\'écran avec un message', () => {
  const d = make([F('OPT', 'char(1)', 5, 'B', { values: ['2', '4'] })]);
  const s = player(d, [{ format: 'FMTX', fields: { OPT: '9' } }]);
  s.call('W', 'FMTX');
  assert.throws(() => s.call('R', 'FMTX'), /saisie refusée par l'écran : Zone OPT : valeur '9' non autorisée \(valeurs permises : 2, 4\)/);
});

test('VALUES : le blanc est accepté seulement s\'il est listé', () => {
  const listed = make([F('OPT', 'char(1)', 5, 'B', { values: ['', '2'] })]);
  const a = player(listed, [{ format: 'FMTX', fields: { OPT: ' ' } }]);
  a.call('W', 'FMTX');
  assert.equal(a.call('R', 'FMTX').status, '0');
  const b = player(make([F('OPT', 'char(1)', 5, 'B', { values: ['2'] })]), [{ format: 'FMTX', fields: { OPT: '' } }]);
  b.call('W', 'FMTX');
  assert.throws(() => b.call('R', 'FMTX'), /valeur '' non autorisée \(valeurs permises : 2\)/);
});

test('VALUES : sensible à la casse avec lc, majuscules sinon', () => {
  const lc = player(make([F('OPT', 'char(1)', 5, 'B', { lc: true, values: ['a'] })]), [{ format: 'FMTX', fields: { OPT: 'A' } }]);
  lc.call('W', 'FMTX');
  assert.throws(() => lc.call('R', 'FMTX'), /valeur 'A' non autorisée/);
  const upDef = make([F('OPT', 'char(1)', 5, 'B', { values: ['A'] })]);
  const up = player(upDef, [{ format: 'FMTX', fields: { OPT: 'a' } }]);
  up.call('W', 'FMTX');
  assert.equal(read(up, upDef).get('OPT'), 'A');
});

test('VALUES : définitions invalides refusées', () => {
  fail([F('OPT', 'char(1)', 5, 'B', { values: 'AB' })], '"values" doit être une liste de chaînes');
  fail([F('OPT', 'char(1)', 5, 'B', { values: [1] })], '"values" doit être une liste de chaînes');
  fail([F('QTE', 'zoned(3:0)', 5, 'B', { values: ['1'] })], '"values" n\'est permis que sur une zone char');
  fail([F('OPT', 'char(1)', 5, 'B', { values: ['AB'] })], 'valeur \'AB\' de "values" plus longue que la zone');
});

const clock = () => new Date(2026, 2, 4, 14, 5, 9);

test('zone DATE avec editCode Y : JJ/MM/AA, hors AREA', () => {
  const d = make([{ system: 'DATE', usage: 'O', row: 1, col: 70, editCode: 'Y' }, F('X', 'char(1)', 5)]);
  assert.deepEqual(d.formats.FMTX.fields.map(f => f.name), ['X']);
  const s = player(d, [], clock);
  s.call('W', 'FMTX');
  const field = s.terminal.shown[0].fields.find(f => f.name === '*DATE');
  assert.deepEqual([field.row, field.col, field.length, field.usage, field.value], [1, 70, 8, 'O', '04/03/26']);
});

test('zone DATE sans editCode : JJMMAA ; zone TIME : HH:MM:SS', () => {
  const d = make([{ system: 'DATE', usage: 'O', row: 1, col: 60 }, { system: 'TIME', usage: 'O', row: 1, col: 70 }, F('X', 'char(1)', 5)]);
  const s = player(d, [], clock);
  s.call('W', 'FMTX');
  const byName = Object.fromEntries(s.terminal.shown[0].fields.map(f => [f.name, f.value]));
  assert.equal(byName['*DATE'], '040326');
  assert.equal(byName['*TIME'], '14:05:09');
});

test('zone système : saisie refusée, définitions invalides refusées', () => {
  const d = make([{ system: 'TIME', usage: 'O', row: 1, col: 70 }, F('X', 'char(1)', 5)]);
  const s = player(d, [{ format: 'FMTX', fields: { '*TIME': '1' } }], clock);
  s.call('W', 'FMTX');
  assert.throws(() => s.call('R', 'FMTX'), /Zone \*TIME non saisissable/);
  fail([{ system: 'USER', usage: 'O', row: 1, col: 1 }], "zone système 'USER' inconnue (DATE ou TIME)");
  fail([{ system: 'DATE', usage: 'I', row: 1, col: 1 }], "zone système 'DATE' : usage 'O' obligatoire");
  fail([{ system: 'DATE', usage: 'O', row: 1, col: 1, editCode: 'Z' }], "\"editCode\" doit être 'Y'");
  fail([{ system: 'TIME', usage: 'O', row: 1, col: 75 }], 'sort de l\'écran');
});

const CTL = (extra = {}, curs = F('CURS', 'zoned(4:0)', 0, 'H')) => displaysFrom({ ECRAN: { formats: {
  SFL1: { subfile: {}, fields: [F('OPT', 'char(1)', 6), F('CODE', 'char(6)', 6, 'O')] },
  CTL1: { control: { subfile: 'SFL1', size: 10, page: 3, display: '32', end: { if: '90', text: '*MORE' }, cursorRrn: 'CURS', ...extra },
          fields: [curs] },
} } }).ECRAN;
const ctl = (definition, script) => {
  const s = player(definition, script);
  for (let n = 1; n <= 7; n++) {
    s.call('SW', 'SFL1', { rrn: n, area: area.encodeArea(definition.formats.SFL1.fields, new Map([['OPT', ''], ['CODE', `C${n}`]])) });
  }
  s.call('W', 'CTL1', { indicators: withInd(32) });
  return s;
};
const curs = (definition, p) => area.decodeArea(definition.formats.CTL1.fields, p.area).get('CURS');

test('cursorRrn : rang de la dernière ligne saisie', () => {
  const d = CTL();
  const s = ctl(d, [{ format: 'CTL1', lines: [{ where: { CODE: 'C2' }, fields: { OPT: '1' } }, { where: { CODE: 'C3' }, fields: { OPT: '1' } }] }]);
  assert.equal(curs(d, s.call('R', 'CTL1')), 3);
});

test('cursorRrn : 0 sans saisie de ligne', () => {
  const d = CTL();
  const s = ctl(d, [{ format: 'CTL1' }]);
  assert.equal(curs(d, s.call('R', 'CTL1', { area: area.encodeArea(d.formats.CTL1.fields, new Map([['CURS', 5]])) })), 0);
});

test('cursorRrn : définitions invalides refusées', () => {
  const message = /"cursorRrn" doit nommer une zone cachée \(H\) numérique du contrôle sans décimales/;
  assert.throws(() => CTL({ cursorRrn: 'NOPE' }), message);
  assert.throws(() => CTL({}, F('CURS', 'char(4)', 0, 'H')), message);
  assert.throws(() => CTL({}, F('CURS', 'zoned(4:0)', 2, 'O')), message);
});

test('end "scrbar" : accepté, aucun texte de fin affiché', () => {
  const d = CTL({ end: 'scrbar' });
  assert.equal(d.formats.CTL1.control.end.text, 'scrbar');
  const s = ctl(d, []);
  assert.equal(s.terminal.shown[s.terminal.shown.length - 1].subfile.end, undefined);
  assert.throws(() => CTL({ end: 'autre' }), /"end" doit être/);
});

test('end { if, text: "scrbar" } : condition conservée comme pour *MORE', () => {
  const d = CTL({ end: { if: '63', text: 'scrbar' } });
  assert.deepEqual(d.formats.CTL1.control.end, { condition: [{ indicator: 63, negated: false }], text: 'scrbar' });
});

test('zone système avec attributes : acceptée et conservée (cosmétique)', () => {
  const d = make([{ system: 'DATE', usage: 'O', row: 1, col: 60, attributes: [{ attributes: ['HI'], color: 'WHT', if: '40' }] }, F('X', 'char(1)', 5)]);
  assert.deepEqual(d.formats.FMTX.system[0].attributes, [{ attributes: ['HI'], color: 'WHT', condition: [{ indicator: 40, negated: false }] }]);
  fail([{ system: 'DATE', usage: 'O', row: 1, col: 60, attributes: 'HI' }], '"attributes" doit être une liste');
});

test('zone système dans un format sous-fichier refusée', () => {
  assert.throws(() => displaysFrom({ ECRAN: { formats: {
    SFL1: { subfile: {}, fields: [F('OPT', 'char(1)', 6), { system: 'TIME', usage: 'O', row: 6, col: 20 }] },
  } } }), /zone système 'TIME' : non permise dans un format sous-fichier/);
});

test('editCode sur TIME refusé', () => {
  fail([{ system: 'TIME', usage: 'O', row: 1, col: 1, editCode: 'Y' }], "\"editCode\" n'est permis que sur DATE");
});

test('zone système : "if" - affichée seulement si l indicateur est actif', () => {
  const d = make([{ system: 'TIME', usage: 'O', row: 1, col: 70, if: '41' }, F('X', 'char(1)', 5)]);
  const s = player(d, [], clock);
  s.call('W', 'FMTX');
  s.call('W', 'FMTX', { indicators: withInd(41) });
  assert.equal(s.terminal.shown[0].fields.some(f => f.name === '*TIME'), false);
  assert.equal(s.terminal.shown[1].fields.some(f => f.name === '*TIME'), true);
});

test('VALUES sans lc : la liste est normalisée comme la saisie (values a accepte la saisie a)', () => {
  const d = make([F('OPT', 'char(1)', 5, 'B', { values: ['a'] })]);
  assert.deepEqual(d.formats.FMTX.fields[0].values, ['A']);
  const s = player(d, [{ format: 'FMTX', fields: { OPT: 'a' } }]);
  s.call('W', 'FMTX');
  assert.equal(read(s, d).get('OPT'), 'A');
});

test('cursorRrn : dernière ligne ciblée (3 puis 2 -> 2), pas la plus grande', () => {
  const d = CTL();
  const s = ctl(d, [{ format: 'CTL1', lines: [{ where: { CODE: 'C3' }, fields: { OPT: '1' } }, { where: { CODE: 'C2' }, fields: { OPT: '1' } }] }]);
  assert.equal(curs(d, s.call('R', 'CTL1')), 2);
});
