// Files : EXTMBR (membres d'un fichier physique déclarés dans tables.json)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { parse, run } = require('./helpers');
const { loadContextFromFolder } = require('../out/context');
const NOT_SUPPORTED = /pas encore support/i;

const COLS = [{ name: 'ID', type: 'packed(3:0)' }, { name: 'LIB', type: 'char(5)' }];
function ctx() {
  const mbr1 = [{ ID: 1, LIB: 'a1' }];
  const mbr2 = [{ ID: 1, LIB: 'b1' }, { ID: 2, LIB: 'b2' }];
  return { programs: {}, tables: {
    T: { keys: ['ID'], columns: COLS, data: mbr1, members: { MBR1: mbr1, MBR2: mbr2 } },
    U: { columns: COLS, data: [{ ID: 9, LIB: 'u' }] },
  } };
}
const DCL = (kw, name = 't') => `dcl-f ${name} rename(${name}f:rt) ${kw};`;

test('EXTMBR : sans EXTMBR ou avec *FIRST, le premier membre ; EXTMBR(nom) lit ce membre', () => {
  assert.deepEqual(run(`${DCL('')} read rt; dsply lib;`, ctx()), ['a1']);
  assert.deepEqual(run(`${DCL("extmbr('*FIRST')")} read rt; dsply lib;`, ctx()), ['a1']);
  assert.deepEqual(run(`${DCL("extmbr('MBR2')")} read rt; dsply lib; read rt; dsply lib;`, ctx()), ['b1', 'b2']);
  assert.deepEqual(run(`${DCL("extmbr('MBR2') keyed")} chain 2 rt; dsply lib;`, ctx()), ['b2']);
});

test('EXTMBR : l\'écriture va dans le membre ciblé seulement', () => {
  const c = ctx();
  run(`${DCL("extmbr('MBR2') usage(*output)")} id = 3; lib = 'b3'; write rt;`, c);
  assert.equal(c.tables.T.members.MBR2.length, 3);
  assert.equal(c.tables.T.members.MBR1.length, 1);
});

test('EXTMBR : le SQL voit le premier membre', () => {
  assert.deepEqual(run(`dcl-s x char(5); exec sql select lib into :x from t where id = 1; dsply x;`, ctx()), ['a1']);
});

test('EXTMBR : membre inconnu, table sans membres, *ALL, variable, minuscules refusés', () => {
  assert.throws(() => run(`${DCL("extmbr('MBR9')")}`, ctx()), /membre MBR9.*MBR1, MBR2/);
  assert.throws(() => run(`${DCL("extmbr('MBR1')", 'u')}`, ctx()), /aucun membre/);
  assert.doesNotThrow(() => run(`${DCL("extmbr('*FIRST')", 'u')}`, ctx()));
  assert.throws(() => parse(`${DCL("extmbr('*ALL')")}`), NOT_SUPPORTED);
  assert.throws(() => parse(`${DCL('extmbr(mbr)')}`), NOT_SUPPORTED);
  assert.throws(() => parse(`${DCL("extmbr('mbr2')")}`), /sensible à la casse/);
  assert.throws(() => parse('dcl-f ecran workstn extmbr(\'M\');'), /sur un fichier écran/);
});

test('EXTMBR avec LIKEFILE : hérité du modèle, surchargeable', () => {
  const model = "dcl-f modele keyed template usage(*input) extdesc('T') extmbr('MBR2'); dcl-ds r likerec(f.tf); ";
  assert.deepEqual(run(`${model}dcl-f f likefile(modele) extfile('T'); read f r; dsply r.lib;`, ctx()), ['b1']);
  assert.deepEqual(run(`${model}dcl-f f likefile(modele) extfile('T') extmbr('MBR1'); read f r; dsply r.lib;`, ctx()), ['a1']);
});

function folderWith(tables) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rpgle-mbr-'));
  fs.writeFileSync(path.join(dir, 'tables.json'), JSON.stringify(tables));
  return dir;
}

test('tables.json : "members" donne les membres, le premier est la table pour le SQL', () => {
  const t = loadContextFromFolder(folderWith({ T: { schema: { id: 'INT' }, members: { m1: [{ id: 1 }], M2: [{ id: 2 }] } } })).tables.T;
  assert.deepEqual(Object.keys(t.members), ['M1', 'M2']);
  assert.strictEqual(t.data, t.members.M1);
});

test('tables.json : "members" exclut "data" et exige des tableaux non vides de noms distincts', () => {
  const load = t => () => loadContextFromFolder(folderWith({ T: { schema: { id: 'INT' }, ...t } }));
  assert.throws(load({ data: [], members: { M1: [] } }), /members.*exclut.*data/);
  assert.throws(load({ members: {} }), /members.*au moins un membre/);
  assert.throws(load({ members: { M1: 'x' } }), /membre M1.*tableau de lignes/);
  assert.throws(load({ members: { m1: [], M1: [] } }), /membre M1 en double/);
});
