// SQL : alias de table (nom de corrélation) dans FROM ; l'alias masque le nom de la table
const test = require('node:test');
const assert = require('node:assert/strict');
const { run, customersContext } = require('./helpers');

const HEAD = `dcl-s nm char(20);\ndcl-s total packed(9:2);\n`;
const sql = (text) => run(HEAD + `exec sql ${text}; dsply %char(sqlcod);`, customersContext());

test('FROM table alias, avec ou sans AS, et colonnes qualifiées par l\'alias', () => {
  assert.deepEqual(run(HEAD + `exec sql select c.name into :nm from customers c where c.id = 2; dsply %trim(nm);`, customersContext()), ['Martin']);
  assert.deepEqual(run(HEAD + `exec sql select c.name into :nm from customers as c where c.id = 3; dsply %trim(nm);`, customersContext()), ['Bernard']);
});

test('l\'alias sert dans ORDER BY et dans les expressions de la liste', () => {
  assert.deepEqual(run(HEAD + `exec sql select c.name into :nm from customers c order by c.balance desc fetch first 1 row only; dsply %trim(nm);`, customersContext()), ['Dupont']);
  assert.deepEqual(run(HEAD + `exec sql select upper(c.name) into :nm from customers c where c.id = 1; dsply %trim(nm);`, customersContext()), ['DUPONT']);
});

test('le nom de la table sert de qualifieur quand il n\'y a pas d\'alias', () => {
  assert.deepEqual(run(HEAD + `exec sql select customers.name into :nm from customers where customers.id = 2; dsply %trim(nm);`, customersContext()), ['Martin']);
});

test('ombrage : avec un alias, le nom d\'origine de la table n\'est plus visible (-206)', () => {
  assert.deepEqual(sql(`select customers.name into :nm from customers c where c.id = 2`), ['-206']);
  assert.deepEqual(sql(`select c.name into :nm from customers c where customers.id = 2`), ['-206']);
});

test('qualifieur inconnu : -206', () => {
  assert.deepEqual(sql(`select z.name into :nm from customers c where c.id = 2`), ['-206']);
});

test('un littéral texte contenant "c." n\'est pas touché', () => {
  assert.deepEqual(run(HEAD + `exec sql select c.name into :nm from customers c where c.city = 'c.x' or c.id = 1; dsply %trim(nm);`, customersContext()), ['Dupont']);
});

test('FROM schema.table : refus explicite (pas de catalogue multi-schémas)', () => {
  assert.throws(() => sql(`select name into :nm from bibli.customers where id = 1`), /schéma.*pas encore support/i);
});
