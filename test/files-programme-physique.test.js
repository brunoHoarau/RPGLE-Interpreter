// Fichiers décrits par programme : EXTFILE avec DISK(n), table typée lue à plat
const test = require('node:test');
const assert = require('node:assert/strict');
const { run, parse } = require('./helpers');

const FLAT = () => ({ programs: {}, tables: { F: { columns: [{ name: 'RECORD', type: 'char(4)' }], recordLength: 4, data: [{ RECORD: 'ABCD' }] } } });

test('EXTFILE avec DISK(n) : nom de table, avec ou sans bibliothèque', () => {
  assert.equal(parse("dcl-f fic disk(4) extfile('MABIB/F');").files[0].extfile, 'F');
  assert.deepEqual(run("dcl-f fic disk(4) extfile('MABIB/F'); dcl-ds d qualified; v char(4) pos(1); end-ds; read fic d; dsply d.v;", FLAT()), ['ABCD']);
  assert.deepEqual(run("dcl-f fic disk(4) extfile('F'); dcl-ds d qualified; v char(4) pos(1); end-ds; read fic d; dsply d.v;", FLAT()), ['ABCD']);
});

test('EXTFILE avec DISK(n) : *EXTDESC, variable, table absente refusés', () => {
  assert.throws(() => parse('dcl-f fic disk(4) extfile(*extdesc);'), /EXTFILE\(\*EXTDESC\).*DISK\(n\)/);
  assert.throws(() => parse('dcl-f fic disk(4) extfile(nom);'), /EXTFILE\(variable\)|pas encore support/i);
  assert.throws(() => run("dcl-f fic disk(4) extfile('MABIB/ABSENT');", FLAT()), /ABSENT absent de context\/tables\.json/);
});

const CLIENT = (extra = {}) => ({ programs: {}, tables: { CLIENT: {
  columns: [{ name: 'ID', type: 'packed(5:0)' }, { name: 'NOM', type: 'char(10)' }, { name: 'NB', type: 'int(10)' }],
  data: [{ ID: 12, NOM: 'Dupont', NB: 258 }, { ID: 20, NOM: 'Martin', NB: 3 }], ...extra } } });
const DS = `dcl-ds d qualified; id packed(5:0) pos(1); nom char(10) pos(4); nb int(10) pos(14); end-ds;\n`;
const DCL = (key = '') => `dcl-f client disk(17) usage(*update:*output:*delete) ${key};\n`;

test('table typée lue à plat : sous-zones décodées à leur position', () => {
  assert.deepEqual(run(DCL() + DS + `read client d; dsply d.id; dsply d.nom; dsply d.nb;`, CLIENT()), ['12', 'Dupont', '258']);
});

test('table typée : longueur ≠ somme des colonnes, types refusés', () => {
  assert.throws(() => run(`dcl-f client disk(18);`, CLIENT()), /longueur d'enregistrement 18 déclarée, 17 calculée \(ID 3 \+ NOM 10 \+ NB 4\)/);
  for (const type of ['date', 'varchar(5)', 'ind', 'time']) {
    const c = { programs: {}, tables: { T: { columns: [{ name: 'X', type }], data: [] } } };
    assert.throws(() => run(`dcl-f t disk(10);`, c), new RegExp(`colonne X de type ${type.split('(')[0].toUpperCase()}.*tampon DB2 non simulé`, 'i'), type);
  }
  assert.throws(() => run(`dcl-f client disk(17);`, { programs: {}, tables: { CLIENT: { columns: [{ name: 'ID', type: 'AUTO' }], data: [{ ID: 1 }] } } }), /décrivez ses zones/);
});

test('table typée : WRITE et UPDATE modifient les lignes typées, vues aussi par le SQL', () => {
  const c = CLIENT();
  run(DCL() + DS + `d.id = 13; d.nom = 'Neuf'; d.nb = 1; write client d;`, c);
  assert.deepEqual(c.tables.CLIENT.data[2], { ID: 13, NOM: 'Neuf', NB: 1 });
  run(DCL() + DS + `read client d; d.nb = 999; update client d;`, c);
  assert.equal(c.tables.CLIENT.data[0].NB, 999);
  assert.deepEqual(run(`dcl-s n char(10); exec sql select nom into :n from client where id = 13; dsply n;`, c), ['Neuf']);
});

test('table typée : clé sur les octets encodés (colonne packed), CHAIN par variable packed', () => {
  const prog = DCL('keyed(*char:3) keyloc(1)') + DS + `dcl-s k packed(5:0); k = 20; chain k client d; dsply d.nom; k = 12; chain k client d; dsply d.nom; k = 1; chain k client d; if not %found(client); dsply 'absent'; endif;`;
  assert.deepEqual(run(prog, CLIENT()), ['Martin', 'Dupont', 'absent']);
});

test('table typée : octets packed illisibles à l\'écriture', () => {
  assert.throws(() => run(DCL() + `dcl-ds b qualified; v char(3) pos(1); end-ds; b.v = 'ABC'; write client b;`, CLIENT()), /packed invalide/);
});
