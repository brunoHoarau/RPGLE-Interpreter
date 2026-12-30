// SQL DB2 for i : UNION / INTERSECT / EXCEPT (fullselect), exécutés sur les résultats de chaque opérande (select-setop.ts)
const test = require('node:test');
const assert = require('node:assert/strict');
const { run } = require('./helpers');
const { planSelect, selectedColumns } = require('../out/sql-engine/select');

const col = (name, type) => ({ name, type });
const tables = () => ({
  // R1 : 1,1,2,2,3,3,3,4,4,5 (page 653 de la référence) ; R2 : 1,1,3,3,4,6,6 ; R3 : 3,5,9
  R1: { columns: [col('N', 'INT')], data: [1, 1, 2, 2, 3, 3, 3, 4, 4, 5].map(N => ({ N })) },
  R2: { columns: [col('N', 'INT')], data: [1, 1, 3, 3, 4, 6, 6].map(N => ({ N })) },
  R3: { columns: [col('N', 'INT')], data: [3, 5, 9].map(N => ({ N })) },
  CUST: { columns: [col('ID', 'INT'), col('NAME', 'CHAR(10)')], data: [{ ID: 1, NAME: 'Dupont' }, { ID: 2, NAME: 'Martin' }, { ID: 3, NAME: 'Bernard' }] },
  ORD: { columns: [col('CUSTID', 'INT'), col('TOTAL', 'INT')], data: [{ CUSTID: 1, TOTAL: 100 }, { CUSTID: 1, TOTAL: 50 }, { CUSTID: 2, TOTAL: 75 }] },
  NUL1: { columns: [col('V', 'INT'), col('W', 'CHAR(3)')], data: [{ V: null, W: 'a' }, { V: 1, W: 'b' }, { V: null, W: 'a' }] },
  NUL2: { columns: [col('V', 'INT'), col('W', 'CHAR(3)')], data: [{ V: null, W: 'a' }, { V: 2, W: 'c' }] },
});
const vars = new Map([['a', 2], ['b', 5]]);
const host = { get: n => vars.get(n.toLowerCase()), set: () => {} };
const plan = (sql, t = tables()) => planSelect(t, sql, host);
const rows = sql => { const p = plan(sql); const names = selectedColumns(p); return p.rows.map(r => names.map(n => r[n])); };
const flat = sql => rows(sql).map(r => r[0]);
const failure = sql => { try { plan(sql); } catch (e) { return e; } return assert.fail(`aucune erreur : ${sql}`); };

test('UNION, UNION ALL, EXCEPT et INTERSECT sur R1 et R2 (doublons supprimés sauf ALL)', () => {
  assert.deepEqual(flat('select n from r1 union select n from r2 order by n'), [1, 2, 3, 4, 5, 6]);
  assert.deepEqual(flat('select n from r1 union distinct select n from r2 order by n'), [1, 2, 3, 4, 5, 6]);
  assert.equal(flat('select n from r1 union all select n from r2').length, 17);
  assert.deepEqual(flat('select n from r1 except select n from r2 order by n'), [2, 5]);
  assert.deepEqual(flat('select n from r1 except distinct select n from r2 order by n'), [2, 5]);
  assert.deepEqual(flat('select n from r1 intersect select n from r2 order by n'), [1, 3, 4]);
  assert.deepEqual(flat('select n from r1 intersect distinct select n from r2 order by n'), [1, 3, 4]);
});

test('UNION ALL garde l\'ordre des opérandes ; DISTINCT garde la première ligne de chaque groupe', () => {
  assert.deepEqual(flat('select n from r3 union all select n from r2 where n < 4'), [3, 5, 9, 1, 1, 3, 3]);
  assert.deepEqual(flat('select n from r3 union select n from r2 where n < 4'), [3, 5, 9, 1]);
});

test('précédence : INTERSECT avant UNION et EXCEPT, sinon de gauche à droite, parenthèses prioritaires', () => {
  assert.deepEqual(flat('select n from r1 union select n from r2 intersect select n from r3 order by 1'), [1, 2, 3, 4, 5]);
  assert.deepEqual(flat('(select n from r1 union select n from r2) intersect select n from r3 order by 1'), [3, 5]);
  assert.deepEqual(flat('select n from r1 except select n from r2 union select n from r3 order by 1'), [2, 3, 5, 9]);
  assert.deepEqual(flat('select n from r1 except (select n from r2 union select n from r3) order by 1'), [2]);
  assert.deepEqual(flat('select n from r3 union select n from r2 except select n from r1 order by 1'), [6, 9]);
});

test('deux NULL sont égaux pour les doublons', () => {
  assert.deepEqual(flat('select v from nul1 union select v from nul2 order by 1'), [1, 2, null]);
  assert.deepEqual(flat('select v from nul1 intersect select v from nul2'), [null]);
  assert.deepEqual(rows('select v, w from nul1 except select v, w from nul2 order by 1'), [[1, 'b']]);
});

test('le nom de la colonne n est celui de R1 ; non nommée sinon (EXPRn)', () => {
  const p = plan("select id as k, name from cust union select custid, 'x' from ord");
  assert.deepEqual(selectedColumns(p), ['K', 'NAME']);
  assert.deepEqual(selectedColumns(plan('select id + 1, name from cust union select custid, name from cust, ord')), ['EXPR1', 'NAME']);
  assert.deepEqual(selectedColumns(plan('select n from r1 union select custid from ord')), ['N']);
});

test('nombre de colonnes différent : SQLCOD -421 ; types incompatibles : SQLCOD -415', () => {
  for (const op of ['union', 'union all', 'except', 'intersect']) {
    const e = failure(`select n from r1 ${op} select n, n from r2`);
    assert.deepEqual([e.sqlCode, e.sqlState], [-421, '42826']);
  }
  const e = failure('select n from r1 union select name from cust');
  assert.deepEqual([e.sqlCode, e.sqlState], [-415, '42825']);
  assert.equal(failure('select name from cust union select n from r1').sqlCode, -415);
  assert.equal(failure('select id from cust except select name from cust').sqlCode, -415);
});

test('ORDER BY du résultat combiné : ordinal ou nom de colonne, FETCH FIRST sur le combiné', () => {
  assert.deepEqual(flat('select n from r1 union select n from r2 order by 1 desc'), [6, 5, 4, 3, 2, 1]);
  assert.deepEqual(flat('select n from r1 union select n from r2 order by n desc fetch first 2 rows only'), [6, 5]);
  assert.deepEqual(flat('select n from r1 union select custid from ord order by n desc fetch first 1 row only'), [5]);
  assert.deepEqual(rows('select id, name from cust union select custid, name from cust, ord order by 2 desc, 1').slice(0, 2), [[1, 'Martin'], [2, 'Martin']]);
  assert.deepEqual(flat('(select n from r1 union select n from r2) order by n fetch first 2 rows only'), [1, 2]);
});

test('ORDER BY autre qu\'un nom de colonne du résultat ou un numéro : refusé ou erreur', () => {
  assert.equal(failure('select n from r1 union select n from r2 order by n + 1').constructor.name, 'NotSupportedError');
  assert.equal(failure('select n from r1 union select n from r2 order by r1.n').constructor.name, 'NotSupportedError');
  assert.equal(failure('select n from r1 union select n from r2 order by x').sqlCode, -208);
  assert.equal(failure('select n from r1 union select n from r2 order by 2').sqlCode, -125);
});

test('ORDER BY et FETCH FIRST dans un opérande : permis seulement entre parenthèses', () => {
  assert.equal(failure('select n from r1 order by n union select n from r2').sqlCode, -104);
  assert.equal(failure('select n from r1 fetch first 1 row only union select n from r2').sqlCode, -104);
  assert.deepEqual(flat('(select n from r1 order by n desc fetch first 1 row only) union all (select n from r2 order by n fetch first 1 row only)'), [5, 1]);
});

test('refus explicites : EXCEPT ALL, INTERSECT ALL, VALUES, INTO hors du premier opérande', () => {
  for (const sql of ['select n from r1 except all select n from r2', 'select n from r1 intersect all select n from r2', 'select n from r1 union values (1)']) {
    assert.equal(failure(sql).constructor.name, 'NotSupportedError', sql);
  }
  assert.equal(failure('select n from r1 union select n into :a from r2').constructor.name, 'NotSupportedError');
});

test('jointure et GROUP BY dans un opérande', () => {
  assert.deepEqual(rows("select c.name, o.total from cust c join ord o on o.custid = c.id where o.total = 100 union select name, 0 from cust where id = 3 order by 1"), [['Bernard', 0], ['Dupont', 100]]);
  assert.deepEqual(rows('select custid, sum(total) from ord group by custid union select id, 0 from cust where id = 3 order by 1'), [[1, 150], [2, 75], [3, 0]]);
});

test('variables hôtes dans les deux opérandes', () => {
  assert.deepEqual(flat('select n from r1 where n = :a union select n from r2 where n = :b'), [2]);
  assert.deepEqual(flat('select n from r3 where n = :b union all select n from r2 where n = :a'), [5]);
  assert.deepEqual(flat('select n from r1 where n = :a union all select n from r3 where n = :b order by 1'), [2, 2, 5]);
});

test('table dérivée sur un fullselect', () => {
  assert.deepEqual(flat('select count(*) from (select n from r1 union select n from r2) x'), [6]);
  assert.deepEqual(flat('select sum(x.k) from (select n from r1 union select n from r2) x (k)'), [21]);
  assert.deepEqual(rows('select r.n, x.k from r3 r join (select n from r1 intersect select n from r2) x (k) on x.k = r.n'), [[3, 3]]);
});

test('sous-requêtes IN, EXISTS corrélé (portée externe passée à chaque opérande) et scalaire', () => {
  assert.deepEqual(flat('select name from cust where id in (select custid from ord where total > 60 union select n from r3 where n = 9) order by 1'), ['Dupont', 'Martin']);
  assert.deepEqual(flat('select name from cust c where exists (select 1 from ord o where o.custid = c.id and o.total = 50 union select 1 from ord o2 where o2.custid = c.id and o2.total = 75) order by 1'), ['Dupont', 'Martin']);
  assert.deepEqual(flat('select name from cust where id = (select max(n) from r1 where n = 1 union select min(n) from r2 where n = 1)'), ['Dupont']);
  assert.deepEqual(flat('select name from cust where id not in (select custid from ord union select 9 from r3 where n = 9) order by 1'), ['Bernard']);
});

test('INSERT ... SELECT ... UNION', () => {
  const t = tables();
  t.COPIE = { columns: [col('ID', 'INT'), col('NAME', 'CHAR(10)')], data: [] };
  const out = run(`dcl-s k int(10);
exec sql insert into copie (id, name) select id, name from cust where id = 1 union select custid, 'cmd' from ord where total = 75 union select 7, 'sept' from r3 where n = 9;
dsply %char(sqlcod);
exec sql select count(*) into :k from copie;
dsply %char(k);`, { programs: {}, tables: t });
  assert.deepEqual(out, ['0', '3']);
  assert.deepEqual(t.COPIE.data.map(r => r.ID), [1, 2, 7]);
});

const HEAD = 'dcl-s c char(10);\ndcl-s n int(10);\n';
const ctx = () => ({ programs: {}, tables: tables() });

test('curseur sur un fullselect : OPEN, FETCH, SQLCOD 100 à la fin', () => {
  const out = run(HEAD + `exec sql declare c1 cursor for select name, id from cust where id = 1 union select 'zz', n from r3 where n = 9 order by 2 desc;
exec sql open c1;
exec sql fetch c1 into :c, :n;
dow sqlcod = 0;
  dsply %trim(c) + ' ' + %char(n);
  exec sql fetch c1 into :c, :n;
enddo;
dsply %char(sqlcod);`, ctx());
  assert.deepEqual(out, ['zz 9', 'Dupont 1', '100']);
});

test('SELECT INTO sur un fullselect : une ligne, sinon SQLCOD -811 ; premier opérande entre parenthèses', () => {
  const body = where => HEAD + `exec sql select name, id into :c, :n from cust where id = 1 union select name, id from cust where ${where};
dsply %trim(c) + ' ' + %char(n) + ' ' + %char(sqlcod);`;
  assert.deepEqual(run(body('id = 1'), ctx()), ['Dupont 1 0']);
  assert.deepEqual(run(body('id = 2').replace('dsply', 'c = \'-\'; dsply'), ctx()).pop().endsWith('-811'), true);
  assert.deepEqual(run(HEAD + `exec sql (select id into :n from cust where id = 3) union (select id from cust where id = 3);
dsply %char(n);`, ctx()), ['3']);
});
