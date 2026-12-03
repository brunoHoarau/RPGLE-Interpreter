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
