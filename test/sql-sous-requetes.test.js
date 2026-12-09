const test = require('node:test');
const assert = require('node:assert/strict');
const { run, customersContext } = require('./helpers');

// Clients 1 Dupont, 2 Martin, 3 Bernard ; commandes des clients 1 (x2) et 2
function ctxWithOrders() {
  const c = customersContext();
  c.tables.ORDERS = { columns: [], data: [{ ID: 10, CUSTID: 1, TOTAL: 100 }, { ID: 11, CUSTID: 1, TOTAL: 50 }, { ID: 12, CUSTID: 2, TOTAL: 75 }] };
  return c;
}
const names = ctx => ctx.tables.CUSTOMERS.data.map(r => r.NAME);

test('IN (sous-requête) : clients ayant une commande', () => {
  const ctx = ctxWithOrders();
  run(`exec sql delete from customers where id in (select custid from orders);`, ctx);
  assert.deepEqual(names(ctx), ['Bernard']);
});

test('NOT IN (sous-requête) : clients sans commande', () => {
  const ctx = ctxWithOrders();
  run(`exec sql delete from customers where id not in (select custid from orders);`, ctx);
  assert.deepEqual(names(ctx), ['Dupont', 'Martin']);
});

test('NOT IN avec un NULL dans la sous-requête ne retient aucune ligne', () => {
  const ctx = ctxWithOrders();
  ctx.tables.ORDERS.data.push({ ID: 13, CUSTID: null, TOTAL: 5 });
  run(`exec sql delete from customers where id not in (select custid from orders);`, ctx);
  assert.deepEqual(names(ctx), ['Dupont', 'Martin', 'Bernard']);
});

test('IN (sous-requête) avec WHERE et variable hôte dans la sous-requête', () => {
  const ctx = ctxWithOrders();
  const out = run(`
    dcl-s mini int(10) inz(60);
    dcl-s n int(10);
    exec sql select count(*) into :n from customers where id in (select custid from orders where total > :mini);
    dsply n;
  `, ctx);
  assert.deepEqual(out, ['2']);
});

test('EXISTS et NOT EXISTS (non corrélés)', () => {
  const ctx = ctxWithOrders();
  const out = run(`
    dcl-s a int(10);
    dcl-s b int(10);
    exec sql select count(*) into :a from customers where exists (select 1 from orders where total > 90);
    exec sql select count(*) into :b from customers where not exists (select 1 from orders where total > 90);
    dsply a;
    dsply b;
  `, ctx);
  assert.deepEqual(out, ['3', '0']);
});

test('sous-requête scalaire dans une comparaison', () => {
  const ctx = ctxWithOrders();
  run(`exec sql delete from customers where balance > (select max(balance) from customers where id = 3);`, ctx);
  assert.deepEqual(names(ctx), ['Martin', 'Bernard']);
});

test('sous-requête scalaire sans ligne vaut NULL', () => {
  const ctx = ctxWithOrders();
  run(`exec sql delete from customers where balance > (select total from orders where id = 99);`, ctx);
  assert.equal(ctx.tables.CUSTOMERS.data.length, 3);
});

test('sous-requête scalaire à plusieurs lignes : SQLCOD -811', () => {
  const ctx = ctxWithOrders();
  const out = run(`
    exec sql delete from customers where balance > (select total from orders);
    dsply sqlcod;
  `, ctx);
  assert.deepEqual(out, ['-811']);
  assert.equal(ctx.tables.CUSTOMERS.data.length, 3);
});

test('sous-requête à plusieurs colonnes : SQLCOD -412', () => {
  const ctx = ctxWithOrders();
  const out = run(`
    exec sql delete from customers where id in (select id, custid from orders);
    dsply sqlcod;
  `, ctx);
  assert.deepEqual(out, ['-412']);
});

test('ANY, SOME et ALL', () => {
  const ctx = ctxWithOrders();
  const out = run(`
    dcl-s a int(10);
    dcl-s b int(10);
    dcl-s c int(10);
    exec sql select count(*) into :a from orders where total > any (select total from orders where custid = 1);
    exec sql select count(*) into :b from orders where total >= all (select total from orders);
    exec sql select count(*) into :c from orders where total < some (select total from orders where custid = 1);
    dsply a;
    dsply b;
    dsply c;
  `, ctx);
  assert.deepEqual(out, ['2', '1', '2']);
});

test('= ALL sur un ensemble vide est vrai, = ANY est faux', () => {
  const ctx = ctxWithOrders();
  const out = run(`
    dcl-s a int(10);
    dcl-s b int(10);
    exec sql select count(*) into :a from orders where total = all (select total from orders where id = 99);
    exec sql select count(*) into :b from orders where total = any (select total from orders where id = 99);
    dsply a;
    dsply b;
  `, ctx);
  assert.deepEqual(out, ['3', '0']);
});

test('sous-requête dans UPDATE', () => {
  const ctx = ctxWithOrders();
  run(`exec sql update customers set city = 'X' where id in (select custid from orders);`, ctx);
  assert.deepEqual(ctx.tables.CUSTOMERS.data.map(r => r.CITY), ['X', 'X', 'Marseille']);
});

test('sous-requête dans HAVING', () => {
  const ctx = ctxWithOrders();
  const out = run(`
    dcl-s c int(10);
    exec sql select custid into :c from orders group by custid having sum(total) > (select max(total) from orders where custid = 2);
    dsply c;
  `, ctx);
  assert.deepEqual(out, ['1']);
});

test('sous-requête scalaire dans la liste du SELECT', () => {
  const ctx = ctxWithOrders();
  const out = run(`
    dcl-s m packed(9:2);
    exec sql select (select max(total) from orders) into :m from customers where id = 1;
    dsply m;
  `, ctx);
  assert.deepEqual(out, ['100']);
});

test('sous-requête corrélée refusée explicitement', () => {
  const ctx = ctxWithOrders();
  assert.throws(() => run(`exec sql delete from customers c where exists (select 1 from orders o where o.custid = c.id);`, ctx), /corrél|pas encore support|inconnu/i);
  assert.equal(ctx.tables.CUSTOMERS.data.length, 3);
});
