// SQL DB2 for i : variables indicatrices (:v :ind et :v INDICATOR :ind) dans SELECT INTO et FETCH INTO
const test = require('node:test');
const assert = require('node:assert/strict');
const { run } = require('./helpers');

const ctx = () => ({ programs: {}, tables: { ART: {
  columns: [{ name: 'ID', type: 'INT' }, { name: 'CAT', type: 'CHAR(3)' }, { name: 'QTE', type: 'INT' }],
  data: [{ ID: 1, CAT: 'A', QTE: 5 }, { ID: 2, CAT: null, QTE: 6 }, { ID: 3, CAT: null, QTE: 6 }] } } });
const HEAD = `dcl-s c char(3) inz('zzz');\ndcl-s q int(10);\ndcl-s ic int(5) inz(9);\ndcl-s iq int(5) inz(9);\n`;

test('SELECT INTO : indicateur à 0 si la valeur est renseignée, à -1 si NULL (variable hôte inchangée)', () => {
  assert.deepEqual(run(HEAD + `exec sql select cat, qte into :c :ic, :q :iq from art where id = 1;
dsply %trim(c) + ' ' + %char(ic) + ' ' + %char(q) + ' ' + %char(iq) + ' ' + %char(sqlcod);
exec sql select cat, qte into :c :ic, :q :iq from art where id = 2;
dsply %trim(c) + ' ' + %char(ic) + ' ' + %char(q) + ' ' + %char(iq) + ' ' + %char(sqlcod);`, ctx()), ['A 0 5 0 0', 'A -1 6 0 0']);
});

test('forme INDICATOR, et NULL sans indicateur toujours en -305 (rien n\'est affecté)', () => {
  assert.deepEqual(run(HEAD + `exec sql select cat into :c indicator :ic from art where id = 2;
dsply %char(ic) + ' ' + %char(sqlcod);
exec sql select cat, qte into :c, :q :iq from art where id = 2;
dsply %trim(c) + ' ' + %char(q) + ' ' + %char(sqlcod);`, ctx()), ['-1 0', 'zzz 0 -305']);
});

test('FETCH INTO : indicateurs, y compris sur NULL', () => {
  assert.deepEqual(run(HEAD + `exec sql declare c1 cursor for select cat, qte from art order by id;
exec sql open c1;
exec sql fetch c1 into :c :ic, :q;
dow sqlcod = 0;
  dsply %trim(c) + ' ' + %char(ic) + ' ' + %char(q);
  exec sql fetch c1 into :c :ic, :q;
enddo;`, ctx()), ['A 0 5', 'A -1 6', 'A -1 6']);
});

test('DISTINCT : les NULL sont égaux entre eux', () => {
  assert.deepEqual(run(HEAD + `exec sql declare c1 cursor for select distinct cat, qte from art order by qte;
exec sql open c1;
exec sql fetch c1 into :c :ic, :q;
dow sqlcod = 0;
  dsply %char(ic) + ' ' + %char(q);
  exec sql fetch c1 into :c :ic, :q;
enddo;`, ctx()), ['0 5', '-1 6']);
});
