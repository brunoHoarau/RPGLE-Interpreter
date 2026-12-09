// SQL : table qualifiée par une bibliothèque (schéma.table ou schéma/table)
const test = require('node:test');
const assert = require('node:assert/strict');
const { run, customersContext } = require('./helpers');

const HEAD = `dcl-s nm char(20);\n`;
const exec = (text, context = customersContext()) => run(HEAD + `exec sql ${text}; dsply %trim(nm); dsply %char(sqlcod);`, context);

test('schéma.table et schéma/table retombent sur la table du même nom si aucune clé qualifiée n\'existe', () => {
  assert.deepEqual(exec(`select name into :nm from mylib.customers where id = 2`), ['Martin', '0']);
  assert.deepEqual(exec(`select name into :nm from mylib/customers where id = 3`), ['Bernard', '0']);
});

test('une table déclarée sous la clé SCHEMA.TABLE est prioritaire sur la table sans schéma', () => {
  const ctx = customersContext();
  ctx.tables['LIB2.CUSTOMERS'] = { columns: [], data: [{ ID: 1, NAME: 'Autre', CITY: 'X', BALANCE: 0 }] };
  assert.deepEqual(exec(`select name into :nm from lib2.customers where id = 1`, ctx), ['Autre', '0']);
  assert.deepEqual(exec(`select name into :nm from customers where id = 1`, ctx), ['Dupont', '0']);
});

test('le nom de corrélation par défaut est la table sans le schéma ; alias possible', () => {
  assert.deepEqual(exec(`select customers.name into :nm from mylib.customers where customers.id = 2`), ['Martin', '0']);
  assert.deepEqual(exec(`select c.name into :nm from mylib.customers c where c.id = 1`), ['Dupont', '0']);
});

test('schéma.table dans une jointure, INSERT, UPDATE et DELETE', () => {
  const ctx = customersContext();
  assert.deepEqual(exec(`select c.name into :nm from mylib.customers c join mylib.customers d on c.id = d.id where c.id = 2`, ctx), ['Martin', '0']);
  assert.deepEqual(exec(`update mylib.customers set name = 'Zed' where id = 1`, ctx), ['', '0']);
  assert.deepEqual(exec(`select name into :nm from customers where id = 1`, ctx), ['Zed', '0']);
  assert.deepEqual(exec(`delete from mylib.customers where id = 1`, ctx), ['', '0']);
  assert.deepEqual(exec(`select name into :nm from customers where id = 1`, ctx), ['', '100']);
});

test('table absente sous un schéma : erreur explicite', () => {
  assert.deepEqual(exec(`select name into :nm from mylib.nope where id = 2`), ['', '-204']);
});
