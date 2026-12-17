// SQL DB2 for i : types de colonne et de variable hôte dans l'évaluateur (LENGTH d'un CHAR(n))
const test = require('node:test');
const assert = require('node:assert/strict');
const { run } = require('./helpers');

// Table à types déclarés : LIB CHAR(10), LONG VARCHAR(10)
const typed = { programs: {}, tables: { ART: { columns: [{ name: 'LIB', type: 'CHAR(10)' }, { name: 'LONG', type: 'VARCHAR(10)' }], data: [{ LIB: 'ab', LONG: 'ab' }, { LIB: null, LONG: null }] } } };
const HEAD = `dcl-s n int(10);\ndcl-s c char(8) inz('ab');\ndcl-s v varchar(8) inz('ab');\n`;

test('LENGTH d\'une colonne CHAR(n) : n (blancs de bourrage compris) ; VARCHAR : longueur réelle ; NULL : NULL', () => {
  assert.deepEqual(run(HEAD + `exec sql select length(lib) into :n from art fetch first 1 row only; dsply %char(n);`, typed), ['10']);
  assert.deepEqual(run(HEAD + `exec sql select length(long) into :n from art fetch first 1 row only; dsply %char(n);`, typed), ['2']);
  assert.deepEqual(run(HEAD + `exec sql select length(rtrim(lib)) into :n from art fetch first 1 row only; dsply %char(n);`, typed), ['2']);
  assert.deepEqual(run(HEAD + `exec sql select count(*) into :n from art where length(lib) = 10; dsply %char(n);`, typed), ['1']);
});

test('LENGTH d\'une variable hôte : CHAR(n) vaut n, VARCHAR la longueur réelle', () => {
  assert.deepEqual(run(HEAD + `exec sql select length(:c) into :n from art fetch first 1 row only; dsply %char(n);`, typed), ['8']);
  assert.deepEqual(run(HEAD + `exec sql select length(:v) into :n from art fetch first 1 row only; dsply %char(n);`, typed), ['2']);
});

test('LENGTH d\'un CHAR(n) dans ORDER BY', () => {
  const out = run(HEAD + `dcl-s m int(10);\nexec sql select length(lib) into :m from art order by length(lib) fetch first 1 row only; dsply %char(m);`, typed);
  assert.deepEqual(out, ['10']);
});

test('LENGTH d\'un CHAR(n) en requête groupée : liste, GROUP BY, HAVING, ORDER BY', () => {
  assert.deepEqual(run(HEAD + `exec sql select length(lib) into :n from art where lib is not null group by lib; dsply %char(n);`, typed), ['10']);
  assert.deepEqual(run(HEAD + `exec sql select max(length(lib)) into :n from art; dsply %char(n);`, typed), ['10']);
  assert.deepEqual(run(HEAD + `exec sql select count(*) into :n from art group by length(lib) having length(lib) = 10; dsply %char(n);`, typed), ['1']);
  assert.deepEqual(run(HEAD + `exec sql select length(lib) into :n from art where lib is not null group by lib order by length(lib); dsply %char(n);`, typed), ['10']);
});

test('LENGTH d\'un CHAR(n) dans UPDATE SET', () => {
  const ctx = { programs: {}, tables: { ART: { columns: [{ name: 'LIB', type: 'CHAR(10)' }, { name: 'LONG', type: 'VARCHAR(10)' }, { name: 'N', type: 'INT(10)' }], data: [{ LIB: 'ab', LONG: 'ab', N: 0 }] } } };
  assert.deepEqual(run(HEAD + `exec sql update art set n = length(lib); exec sql select n into :n from art; dsply %char(n);`, ctx), ['10']);
  assert.deepEqual(run(HEAD + `exec sql update art set n = length(long) + length(:c); exec sql select n into :n from art; dsply %char(n);`, ctx), ['10']);
});
