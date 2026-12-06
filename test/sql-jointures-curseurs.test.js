// SQL : jointures dans SELECT INTO et dans les curseurs (variables hôtes, -811, -305, FETCH FIRST)
const test = require('node:test');
const assert = require('node:assert/strict');
const { run, customersContext } = require('./helpers');

const HEAD = `dcl-s nm char(20);\ndcl-s id packed(5:0);\ndcl-s total packed(9:2);\ndcl-s min packed(9:2);\n`;
function ctx() {
  const c = customersContext();
  c.tables.ORDERS = { columns: [], data: [{ ID: 10, CUSTID: 1, TOTAL: 100 }, { ID: 11, CUSTID: 1, TOTAL: 50 }, { ID: 12, CUSTID: 2, TOTAL: 75 }] };
  return c;
}
const LOOP = `exec sql fetch c1 into :nm, :total;\ndow sqlcod = 0;\n  dsply %trim(nm) + ' ' + %char(total);\n  exec sql fetch c1 into :nm, :total;\nenddo;\n`;

test('SELECT INTO sur une jointure : une ligne -> 0, plusieurs -> -811, aucune -> 100', () => {
  const into = (where) => run(HEAD + `exec sql select c.name, o.total into :nm, :total from customers c join orders o on c.id = o.custid where ${where}; dsply %trim(nm); dsply %char(sqlcod);`, ctx());
  assert.deepEqual(into('o.id = 12'), ['Martin', '0']);
  assert.deepEqual(into('c.id = 1'), ['', '-811']);
  assert.deepEqual(into('o.id = 99'), ['', '100']);
});

test('SELECT INTO : colonne NULL d\'un LEFT JOIN sans indicateur -> -305', () => {
  assert.deepEqual(run(HEAD + `exec sql select o.total into :total from customers c left join orders o on c.id = o.custid where c.id = 3; dsply %char(sqlcod);`, ctx()), ['-305']);
});

test('curseur sur une jointure avec variable hôte, tri et FETCH FIRST', () => {
  const declare = (select) => HEAD + `min = 60;\nexec sql declare c1 cursor for ${select};\nexec sql open c1;\n` + LOOP;
  assert.deepEqual(run(declare(`select c.name, o.total from customers c join orders o on c.id = o.custid where o.total > :min order by o.total`), ctx()), ['Martin 75.00', 'Dupont 100.00']);
  assert.deepEqual(run(declare(`select c.name, o.total from customers c join orders o on c.id = o.custid and o.total > :min order by o.total desc fetch first 1 row only`), ctx()), ['Dupont 100.00']);
});

test('curseur : la jointure est évaluée à OPEN, avec les valeurs courantes', () => {
  const source = HEAD + `min = 90;\nexec sql declare c1 cursor for select c.name, o.total from customers c join orders o on c.id = o.custid where o.total > :min;\n`
    + `min = 60;\nexec sql open c1;\n` + LOOP;
  assert.deepEqual(run(source, ctx()), ['Dupont 100.00', 'Martin 75.00']);
});
