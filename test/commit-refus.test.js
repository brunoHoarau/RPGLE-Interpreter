// COMMIT / ROLBK : constructions refusées explicitement
const test = require('node:test');
const assert = require('node:assert/strict');
const { parse } = require('./helpers');
const NOT_SUPPORTED = /pas encore support/i;

test('extenseurs M et R de COMMIT / ROLBK refusés', () => {
  assert.throws(() => parse(`commit(m);`), NOT_SUPPORTED);
  assert.throws(() => parse(`rolbk(r);`), NOT_SUPPORTED);
  assert.throws(() => parse(`commit(em);`), NOT_SUPPORTED);
});

test('ROLBK n\'a pas d\'opérande', () => {
  assert.throws(() => parse(`rolbk 'x';`), NOT_SUPPORTED);
});

test('COMMIT sur un fichier sans USAGE modifiant, ou écran, refusé', () => {
  assert.throws(() => parse(`dcl-f client keyed commit;`), NOT_SUPPORTED);
  assert.throws(() => parse(`dcl-f client usage(*input) keyed commit;`), NOT_SUPPORTED);
  assert.throws(() => parse(`dcl-f ecran workstn commit;`), NOT_SUPPORTED);
});

test('COMMIT de DCL-F : paramètre mal formé ou sur TEMPLATE', () => {
  assert.throws(() => parse(`dcl-f client usage(*update) keyed commit(1);`), NOT_SUPPORTED);
  assert.throws(() => parse(`dcl-f client usage(*update) keyed template commit;`), NOT_SUPPORTED);
});

test('SAVEPOINT, ROLLBACK TO SAVEPOINT, HOLD, SET TRANSACTION refusés', () => {
  assert.throws(() => parse(`exec sql savepoint a on rollback retain cursors;`), NOT_SUPPORTED);
  assert.throws(() => parse(`exec sql rollback to savepoint a;`), NOT_SUPPORTED);
  assert.throws(() => parse(`exec sql release savepoint a;`), NOT_SUPPORTED);
  assert.throws(() => parse(`exec sql commit hold;`), NOT_SUPPORTED);
  assert.throws(() => parse(`exec sql rollback hold;`), NOT_SUPPORTED);
  assert.throws(() => parse(`exec sql set transaction isolation level read committed;`), NOT_SUPPORTED);
});

test('isolation WITH NC/UR/CS/RS/RR sur une instruction SQL refusée', () => {
  for (const level of ['nc', 'ur', 'cs', 'rs', 'rr']) {
    assert.throws(() => parse(`exec sql update client set solde = 0 with ${level};`), NOT_SUPPORTED);
  }
});
