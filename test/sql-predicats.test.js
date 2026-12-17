const test = require('node:test');
const assert = require('node:assert/strict');
const { run, customersContext } = require('./helpers');

const names = ctx => ctx.tables.CUSTOMERS.data.map(r => r.NAME);

test('LIKE avec % sélectionne les lignes correspondantes', () => {
  const ctx = customersContext();
  run(`exec sql delete from customers where name like 'D%';`, ctx);
  assert.deepEqual(names(ctx), ['Martin', 'Bernard']);
});

test('LIKE avec _ remplace exactement un caractère', () => {
  const ctx = customersContext();
  run(`exec sql delete from customers where name like 'Mart_n';`, ctx);
  assert.deepEqual(names(ctx), ['Dupont', 'Bernard']);
});

test('NOT LIKE est le complément de LIKE', () => {
  const ctx = customersContext();
  run(`exec sql delete from customers where name not like '%t%';`, ctx);
  assert.deepEqual(names(ctx), ['Dupont', 'Martin']);
});

test('LIKE avec variable hôte et ESCAPE', () => {
  const ctx = customersContext();
  ctx.tables.CUSTOMERS.data[0].NAME = '100%';
  run(`
    dcl-s motif varchar(10) inz('100!%');
    exec sql delete from customers where name like :motif escape '!';
  `, ctx);
  assert.equal(ctx.tables.CUSTOMERS.data.length, 2);
});

test('LIKE ignore les blancs de fin de la colonne', () => {
  const ctx = customersContext();
  ctx.tables.CUSTOMERS.data[0].NAME = 'Dupont   ';
  run(`exec sql delete from customers where name like '%nt';`, ctx);
  assert.deepEqual(names(ctx), ['Martin', 'Bernard']);
});

test('LIKE sur NULL n\'est jamais vrai', () => {
  const ctx = customersContext();
  ctx.tables.CUSTOMERS.data[0].NAME = null;
  run(`exec sql delete from customers where name not like 'Z%';`, ctx);
  assert.equal(ctx.tables.CUSTOMERS.data.length, 1);
});

test('IN (liste) sélectionne les lignes dont la valeur est dans la liste', () => {
  const ctx = customersContext();
  run(`exec sql delete from customers where id in (1, 3);`, ctx);
  assert.deepEqual(names(ctx), ['Martin']);
});

test('IN accepte des chaînes et des variables hôtes ; NOT IN est le complément', () => {
  const ctx = customersContext();
  run(`
    dcl-s v varchar(10) inz('Lyon');
    exec sql delete from customers where city not in ('Paris', :v);
  `, ctx);
  assert.deepEqual(names(ctx), ['Dupont', 'Martin']);
});

test('BETWEEN est inclusif aux deux bornes', () => {
  const ctx = customersContext();
  run(`exec sql delete from customers where id between 1 and 2;`, ctx);
  assert.deepEqual(names(ctx), ['Bernard']);
});

test('NOT BETWEEN et AND ensuite dans la condition', () => {
  const ctx = customersContext();
  run(`exec sql delete from customers where id not between 2 and 3 and name = 'Dupont';`, ctx);
  assert.deepEqual(names(ctx), ['Martin', 'Bernard']);
});

test('SELECT INTO avec LIKE dans WHERE', () => {
  const ctx = customersContext();
  const out = run(`
    dcl-s n varchar(20);
    exec sql select name into :n from customers where name like 'B%';
    dsply n;
  `, ctx);
  assert.deepEqual(out, ['Bernard']);
});

test('IS TRUE / IS FALSE : une condition inconnue (NULL) n\'est ni vraie ni fausse', () => {
  const ctx = customersContext();
  ctx.tables.CUSTOMERS.data[2].BALANCE = null;
  run(`exec sql delete from customers where (balance > 1000) is true;`, ctx);
  assert.deepEqual(names(ctx), ['Martin', 'Bernard']);
  run(`exec sql delete from customers where (balance > 1000) is false;`, ctx);
  assert.deepEqual(names(ctx), ['Bernard']);
});

test('IS NOT TRUE / IS NOT FALSE : le NULL est du côté du « non »', () => {
  const ctx = customersContext();
  ctx.tables.CUSTOMERS.data[2].BALANCE = null;
  run(`exec sql delete from customers where (balance > 1000) is not true;`, ctx);
  assert.deepEqual(names(ctx), ['Dupont']);
  const c2 = customersContext();
  c2.tables.CUSTOMERS.data[2].BALANCE = null;
  run(`exec sql delete from customers where (balance > 1000) is not false;`, c2);
  assert.deepEqual(names(c2), ['Martin']);
});

test('ON et OFF sont des synonymes de TRUE et FALSE', () => {
  const ctx = customersContext();
  run(`exec sql delete from customers where (id > 1) is on;`, ctx);
  assert.deepEqual(names(ctx), ['Dupont']);
  run(`exec sql delete from customers where (id > 1) is not off;`, ctx);
  assert.deepEqual(names(ctx), ['Dupont']);
});

test('IS UNKNOWN reste refusé (absent de la référence)', () => {
  assert.throws(() => run(`exec sql delete from customers where (id > 1) is unknown;`, customersContext()), /pas encore supporté/);
});
