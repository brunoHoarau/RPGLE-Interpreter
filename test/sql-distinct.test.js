// SQL DB2 for i : SELECT DISTINCT / ALL
const test = require('node:test');
const assert = require('node:assert/strict');
const { run } = require('./helpers');

const art = rows => ({ programs: {}, tables: { ART: {
  columns: [{ name: 'CAT', type: 'CHAR(3)' }, { name: 'QTE', type: 'INT' }], data: rows } },
});
const ROWS = () => [
  { CAT: 'B', QTE: 2 }, { CAT: 'A', QTE: 1 }, { CAT: 'A', QTE: 1 }, { CAT: 'B', QTE: 4 }, { CAT: 'B', QTE: 2 },
];
const HEAD = `dcl-s c char(3);\ndcl-s q int(10);\n`;
const HEADI = HEAD + `dcl-s ic int(5);\n`;
const rows = (select, ctx = art(ROWS())) => run(HEADI + `exec sql declare c1 cursor for ${select};
exec sql open c1;
exec sql fetch c1 into :c, :q;
dow sqlcod = 0;
  dsply %trim(c) + ' ' + %char(q);
  exec sql fetch c1 into :c, :q;
enddo;`, ctx);

test('DISTINCT : doublons supprimés, ordre conservé', () => {
  assert.deepEqual(rows('select distinct cat, qte from art order by cat, qte'), ['A 1', 'B 2', 'B 4']);
});

test('ALL : toutes les lignes', () => {
  assert.equal(rows('select all cat, qte from art').length, 5);
});

test('DISTINCT avec FETCH FIRST : la limite s\'applique après la suppression des doublons', () => {
  assert.deepEqual(rows('select distinct cat, qte from art order by cat, qte fetch first 2 rows only'), ['A 1', 'B 2']);
});

test('DISTINCT sur une jointure', () => {
  const ctx = art(ROWS());
  ctx.tables.CAT = { columns: [{ name: 'CODE', type: 'CHAR(3)' }], data: [{ CODE: 'A' }, { CODE: 'B' }] };
  assert.deepEqual(rows('select distinct a.cat, a.qte from art a join cat k on a.cat = k.code order by a.cat, a.qte', ctx), ['A 1', 'B 2', 'B 4']);
});

test('littéral numérique dans la liste du SELECT, avec ou sans jointure, avec ou sans DISTINCT', () => {
  const ctx = art(ROWS());
  ctx.tables.CAT = { columns: [{ name: 'CODE', type: 'CHAR(3)' }], data: [{ CODE: 'A' }, { CODE: 'B' }] };
  assert.deepEqual(rows('select cat, 7 from art where qte = 4', ctx), ['B 7']);
  assert.deepEqual(rows('select distinct a.cat, 1 from art a join cat k on a.cat = k.code order by a.cat', ctx), ['A 1', 'B 1']);
});
