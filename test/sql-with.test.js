// SQL DB2 for i : WITH (expressions de table communes), évaluées une fois dans l'ordre et visibles de tout le fullselect qui suit
const test = require('node:test');
const assert = require('node:assert/strict');
const { run } = require('./helpers');
const { planSelect, selectedColumns } = require('../out/sql-engine/select');

const col = (name, type) => ({ name, type });
const tables = () => ({
  R1: { columns: [col('N', 'INT')], data: [1, 1, 2, 2, 3, 3, 3, 4, 4, 5].map(N => ({ N })) },
  R2: { columns: [col('N', 'INT')], data: [1, 1, 3, 3, 4, 6, 6].map(N => ({ N })) },
  R3: { columns: [col('N', 'INT')], data: [3, 5, 9].map(N => ({ N })) },
  CUST: { columns: [col('ID', 'INT'), col('NAME', 'CHAR(10)')], data: [{ ID: 1, NAME: 'Dupont' }, { ID: 2, NAME: 'Martin' }, { ID: 3, NAME: 'Bernard' }] },
  ORD: { columns: [col('CUSTID', 'INT'), col('TOTAL', 'INT')], data: [{ CUSTID: 1, TOTAL: 100 }, { CUSTID: 1, TOTAL: 50 }, { CUSTID: 2, TOTAL: 75 }] },
});
const vars = new Map([['a', 2]]);
const host = { get: n => vars.get(n.toLowerCase()), set: () => {} };
const plan = (sql, t = tables()) => planSelect(t, sql, host);
const rows = sql => { const p = plan(sql); const names = selectedColumns(p); return p.rows.map(r => names.map(n => r[n])); };
const flat = sql => rows(sql).map(r => r[0]);
const failure = sql => { try { plan(sql); } catch (e) { return e; } return assert.fail(`aucune erreur : ${sql}`); };
const refused = (sql, label) => { const e = failure(sql); assert.equal(e.constructor.name, 'NotSupportedError', sql); if (label) assert.match(e.message, label, sql); };

test('CTE simple, utilisée dans le FROM du fullselect', () => {
  assert.deepEqual(flat('with c as (select id, name from cust where id > 1) select name from c order by id'), ['Martin', 'Bernard']);
  assert.deepEqual(flat('with c as (select id from cust) select count(*) from c'), [3]);
});

test('liste de colonnes de la CTE ; sans liste : noms du SELECT', () => {
  assert.deepEqual(flat("with c (k, nm) as (select id, name from cust) select k from c where nm = 'Martin'"), [2]);
  assert.deepEqual(selectedColumns(plan('with c (k, nm) as (select id, name from cust) select * from c')), ['K', 'NM']);
  assert.deepEqual(selectedColumns(plan('with c as (select id, name from cust) select * from c')), ['ID', 'NAME']);
});

test('une CTE référence les CTE précédentes', () => {
  assert.deepEqual(flat('with a as (select id from cust), b as (select id from a where id > 1) select id from b order by 1'), [2, 3]);
  assert.deepEqual(flat('with a (x) as (select n from r3), b (y) as (select x + 1 from a), c as (select y * 2 as z from b) select z from c order by 1'), [8, 12, 20]);
});

test('CTE utilisée deux fois : auto-jointure avec alias', () => {
  assert.deepEqual(rows('with c as (select id, name from cust) select x.name, y.name from c x join c y on y.id = x.id + 1 order by 1'), [['Dupont', 'Martin'], ['Martin', 'Bernard']]);
  assert.deepEqual(flat('with c as (select n from r3) select count(*) from c a, c b'), [9]);
});

test('CTE de même nom qu\'une table : elle la masque', () => {
  assert.deepEqual(flat('with ord as (select 1 as custid, 5 as total from r3 fetch first 1 row only) select total from ord'), [5]);
  assert.deepEqual(flat('with cust as (select id, name from r3, ord where n = 9 and total = 50 fetch first 1 row only) select count(*) from cust'), [1]);
  assert.deepEqual(flat('select count(*) from ord'), [3]);
});

test('CTE avec agrégat, jointure, sous-requête, table dérivée', () => {
  assert.deepEqual(rows('with s as (select custid, sum(total) as t from ord group by custid) select c.name, s.t from cust c join s on s.custid = c.id order by 1'), [['Dupont', 150], ['Martin', 75]]);
  assert.deepEqual(flat('with a as (select n from r3) select count(*) from (select n from a where n > 3) d'), [2]);
  assert.deepEqual(flat('with big as (select custid from ord where total >= 75) select name from cust where id in (select custid from big) order by 1'), ['Dupont', 'Martin']);
});

test('CTE dans une sous-requête corrélée', () => {
  assert.deepEqual(flat('with big as (select custid, total from ord where total >= 75) select name from cust c where exists (select 1 from big b where b.custid = c.id) order by 1'), ['Dupont', 'Martin']);
  assert.deepEqual(flat('with t as (select custid, total from ord) select name from cust c where 100 = (select max(total) from t where t.custid = c.id)'), ['Dupont']);
});

test('CTE et UNION / INTERSECT / EXCEPT', () => {
  assert.deepEqual(flat('with a as (select n from r1), b as (select n from r2) select n from a except select n from b order by 1'), [2, 5]);
  assert.deepEqual(flat('with u as (select n from r1 union select n from r2) select count(*) from u'), [6]);
  assert.deepEqual(flat('with a as (select n from r3) (select n from a) intersect (select n from r1) order by 1'), [3, 5]);
  assert.deepEqual(flat('with a as (select n from r3) select n from a union all select n from a order by 1'), [3, 3, 5, 5, 9, 9]);
});

test('variable hôte dans une CTE ; niveau d\'isolation en fin de SELECT inchangé', () => {
  assert.deepEqual(flat('with c as (select n from r1 where n = :a) select count(*) from c with ur'), [2]);
  assert.deepEqual(flat('with c as (select n from r3) select n from c where n > 3 order by n fetch first 1 row only for read only with cs'), [5]);
});

test('refus : RECURSIVE, auto-référence, référence à une CTE suivante, (NOT) DETERMINISTIC, SEARCH, CYCLE, INTO dans une CTE', () => {
  refused('with recursive c (n) as (select n from r3) select n from c', /RECURSIVE/);
  refused('with c (n) as (select n from r3 union all select n + 1 from c where n < 5) select n from c', /auto-référence|récursi/i);
  refused('with c as (select n from c) select n from c', /auto-référence|récursi/i);
  refused('with a as (select n from b), b as (select n from r3) select n from a', /suivante|cyclique/i);
  refused('with a not deterministic as (select n from r3) select n from a', /DETERMINISTIC/);
  refused('with a (n) deterministic as (select n from r3) select n from a', /DETERMINISTIC/);
  refused('with a (n) as (select n from r3) search depth first by n set s select n from a', /SEARCH/);
  refused('with a (n) as (select n from r3) cycle n set c to 1 default 0 select n from a', /CYCLE/);
  refused('with a as (select n into :a from r3) select n from a', /INTO/);
});

test('erreurs : nombre de colonnes (-158), noms de colonnes dupliqués, nom de CTE dupliqué, table inconnue', () => {
  assert.equal(failure('with c (a, b) as (select n from r3) select a from c').sqlCode, -158);
  assert.equal(failure('with c (a) as (select n, n from r3) select a from c').sqlCode, -158);
  assert.equal(failure('with c (a, a) as (select n, n from r3) select a from c').sqlCode, -153);
  assert.equal(failure('with c as (select n from r3), c as (select n from r1) select n from c').sqlCode, -601);
  assert.equal(failure('with c as (select n from r3) select n from d').sqlCode, -204);
});

test('WITH ailleurs qu\'en tête du SELECT : refusé', () => {
  refused('select n from r3 where n in (with c as (select n from r1) select n from c)');
  refused('select count(*) from (with c as (select n from r1) select n from c) x', /WITH/);
  refused('with a as (with b as (select n from r1) select n from b) select n from a', /WITH/);
});

const HEAD = 'dcl-s c char(10);\ndcl-s n int(10);\n';
const ctx = () => ({ programs: {}, tables: tables() });

test('SELECT INTO, curseur et INSERT ... SELECT précédés de WITH', () => {
  assert.deepEqual(run(HEAD + `exec sql with x as (select id, name from cust where id = 2) select name, id into :c, :n from x;
dsply %trim(c) + ' ' + %char(n);`, ctx()), ['Martin 2']);
  assert.deepEqual(run(HEAD + `exec sql declare c1 cursor for with x as (select name, id from cust) select name, id from x where id > 1 order by id desc;
exec sql open c1;
exec sql fetch c1 into :c, :n;
dow sqlcod = 0;
  dsply %trim(c) + ' ' + %char(n);
  exec sql fetch c1 into :c, :n;
enddo;`, ctx()), ['Bernard 3', 'Martin 2']);
  const t = tables();
  t.COPIE = { columns: [col('ID', 'INT'), col('NAME', 'CHAR(10)')], data: [] };
  run(`exec sql insert into copie (id, name) with x as (select id, name from cust where id > 1) select id, name from x;`, { programs: {}, tables: t });
  assert.deepEqual(t.COPIE.data.map(r => r.ID), [2, 3]);
});
