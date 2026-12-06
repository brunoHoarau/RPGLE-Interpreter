// SQL : * et corr.* sur une jointure ; corr.* n'existe qu'en élément entier de la liste du SELECT (sinon -104, 42601)
const test = require('node:test');
const assert = require('node:assert/strict');
const { run, customersContext } = require('./helpers');

const HEAD = `dcl-s a1 packed(5:0);\ndcl-s a2 char(20);\ndcl-s a3 char(20);\ndcl-s a4 packed(9:2);\ndcl-s b1 packed(5:0);\ndcl-s b2 packed(5:0);\ndcl-s b3 packed(9:2);\n`;
function ctx() {
  const c = customersContext();
  c.tables.ORDERS = { columns: [], data: [{ ID: 10, CUSTID: 1, TOTAL: 100 }, { ID: 11, CUSTID: 1, TOTAL: 50 }, { ID: 12, CUSTID: 2, TOTAL: 75 }] };
  return c;
}
const JOIN = 'from customers c join orders o on c.id = o.custid where o.id = 12';

test('SELECT * sur une jointure : toutes les colonnes de chaque table, les deux ID conservés, de gauche à droite', () => {
  assert.deepEqual(run(HEAD + `exec sql select * into :a1, :a2, :a3, :a4, :b1, :b2, :b3 ${JOIN}; dsply %char(a1) + ' ' + %char(b1) + ' ' + %char(b2) + ' ' + %char(b3); dsply %trim(a2);`, ctx()), ['2 12 2 75.00', 'Martin']);
});

test('corr.* : colonnes d\'une seule table, mélange avec colonnes et expressions', () => {
  assert.deepEqual(run(HEAD + `exec sql select c.*, o.total into :a1, :a2, :a3, :a4, :b3 ${JOIN}; dsply %trim(a3); dsply %char(b3);`, ctx()), ['Lyon', '75.00']);
  assert.deepEqual(run(HEAD + `exec sql select o.*, upper(c.name) into :b1, :b2, :b3, :a2 ${JOIN}; dsply %char(b2); dsply %trim(a2);`, ctx()), ['2', 'MARTIN']);
});

test('corr.* : alias inconnu -206 ; table masquée par un alias -206', () => {
  assert.deepEqual(run(HEAD + `exec sql select z.* into :a1 ${JOIN}; dsply %char(sqlcod);`, ctx()), ['-206']);
  assert.deepEqual(run(HEAD + `exec sql select customers.* into :a1 ${JOIN}; dsply %char(sqlcod);`, ctx()), ['-206']);
});

test('corr.* avec un alias, dans une expression, dans WHERE / ORDER BY : erreur de syntaxe -104 (42601)', () => {
  for (const text of [`select c.* as x into :a1 ${JOIN}`, `select c.* x into :a1 ${JOIN}`, `select upper(c.*) into :a2 ${JOIN}`,
    `select c.name into :a2 from customers c join orders o on c.* = o.id`, `select c.name into :a2 ${JOIN} and c.* = 1`,
    `select c.name into :a2 ${JOIN} order by c.*`, `select concat(c.name, c.*) into :a2 ${JOIN}`]) {
    assert.deepEqual(run(HEAD + `exec sql ${text}; dsply %char(sqlcod); dsply sqlstt;`, ctx()), ['-104', '42601'], text);
  }
});
