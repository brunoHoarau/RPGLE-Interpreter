const test = require('node:test');
const assert = require('node:assert/strict');
const { run, customersContext } = require('./helpers');

const names = ctx => ctx.tables.CUSTOMERS.data.map(r => r.NAME);
const del = (cond, ctx = customersContext()) => {
  run(`exec sql delete from customers where ${cond};`, ctx);
  return names(ctx);
};

test('(a, b) = (x, y) compare colonne à colonne', () => {
  assert.deepEqual(del(`(id, city) = (1, 'Paris')`), ['Martin', 'Bernard']);
});

test('(a, b) <> (x, y) : vrai dès qu\'une paire diffère', () => {
  assert.deepEqual(del(`(id, city) <> (1, 'Paris')`), ['Dupont']);
});

test('comparaison de lignes ordonnée : lexicographique', () => {
  assert.deepEqual(del(`(id, city) > (2, 'A')`), ['Dupont']);
  assert.deepEqual(del(`(id, city) > (2, 'Lyon')`), ['Dupont', 'Martin']);
  assert.deepEqual(del(`(id, city) >= (2, 'Lyon')`), ['Dupont']);
  assert.deepEqual(del(`(id, city) < (2, 'Z')`), ['Bernard']);
});

test('ligne avec NULL : inconnu tant que la décision n\'est pas prise avant', () => {
  const ctx = customersContext();
  ctx.tables.CUSTOMERS.data[0].CITY = null;
  assert.deepEqual(del(`(id, city) = (1, 'Paris')`, ctx), ['Dupont', 'Martin', 'Bernard']);
  assert.deepEqual(del(`(id, city) = (9, 'Paris')`, ctx), ['Dupont', 'Martin', 'Bernard']);
  assert.deepEqual(del(`(id, city) < (2, 'Z')`, ctx), ['Bernard']);   // 1 < 2 décide avant d'atteindre le NULL
});

test('(a, b) IN ((..), (..)) et NOT IN', () => {
  assert.deepEqual(del(`(id, city) in ((1, 'Paris'), (2, 'Nice'), (3, 'Marseille'))`), ['Martin']);
  assert.deepEqual(del(`(id, city) not in ((1, 'Paris'), (2, 'Lyon'))`), ['Dupont', 'Martin']);
});

test('(a, b) IN (sous-requête à deux colonnes), corrélée ou non', () => {
  assert.deepEqual(del(`(id, name) in (select id, name from customers where id > 1)`), ['Dupont']);
  assert.deepEqual(del(`(id, city) not in (select id, city from customers c2 where c2.balance > 800)`), ['Dupont', 'Bernard']);
});

test('lignes de tailles différentes : SQLCOD -104, rien n\'est supprimé', () => {
  for (const cond of [`(id, city) = (1, 'a', 3)`, `(id, city) in (select id from customers)`]) {
    const ctx = customersContext();
    const out = run(`exec sql delete from customers where ${cond};\n dsply sqlcod;`, ctx);
    assert.deepEqual(out, ['-104']);
    assert.equal(ctx.tables.CUSTOMERS.data.length, 3);
  }
});

test('une ligne hors prédicat est refusée', () => {
  assert.throws(() => run(`exec sql delete from customers where (id, city) is null;`, customersContext()), /pas encore supporté/);
});
