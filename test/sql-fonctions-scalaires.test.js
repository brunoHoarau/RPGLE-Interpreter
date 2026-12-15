const test = require('node:test');
const assert = require('node:assert/strict');
const { run, customersContext } = require('./helpers');

// Évalue une expression SQL scalaire sur la première ligne de CUSTOMERS
const valeur = (expr, type = 'varchar(50)') => run(`
  dcl-s r ${type};
  exec sql select ${expr} into :r from customers fetch first 1 row only;
  dsply r;
`, customersContext())[0];

test('IFNULL, VALUE et NVL renvoient la première valeur non nulle', () => {
  assert.equal(valeur('ifnull(null, 5)', 'int(10)'), '5');
  assert.equal(valeur('ifnull(7, 5)', 'int(10)'), '7');
  assert.equal(valeur('value(null, null, 6)', 'int(10)'), '6');
  assert.equal(valeur('nvl(null, 8)', 'int(10)'), '8');
});

test('IFNULL et NVL exigent deux arguments (SQLCOD -170)', () => {
  const code = expr => run(`
    dcl-s r int(10);
    exec sql select ${expr} into :r from customers fetch first 1 row only;
    dsply %char(sqlcod);
  `, customersContext())[0];
  assert.equal(code('ifnull(1, 2, 3)'), '-170');
  assert.equal(code('nvl(1)'), '-170');
});

test('NULLIF renvoie null si les arguments sont égaux, sinon le premier', () => {
  assert.equal(run(`
    dcl-s r int(10) inz(99);
    dcl-s i int(5);
    exec sql select nullif(1, 1) into :r :i from customers fetch first 1 row only;
    dsply i;
  `, customersContext())[0], '-1');
  assert.equal(valeur('nullif(1, 2)', 'int(10)'), '1');
});

test('NULLIF avec un argument nul renvoie le premier argument', () => {
  assert.equal(valeur("nullif('a', null)"), 'a');
});

test('ABS et ABSVAL renvoient la valeur absolue', () => {
  assert.equal(valeur('abs(-3)', 'int(10)'), '3');
  assert.equal(valeur('absval(-2.5)', 'packed(5:1)'), '2.5');
  assert.equal(valeur('abs(balance)', 'packed(7:2)'), '1500.5');
});

test('ABS d\'une chaîne est refusé (conversion en flottant non simulée)', () => {
  assert.throws(() => valeur("abs('-3')", 'int(10)'), /pas encore supporté/);
});

test('IS DISTINCT FROM considère deux nuls comme égaux', () => {
  const n = where => run(`
    dcl-s r int(5);
    exec sql select count(*) into :r from customers where ${where};
    dsply r;
  `, customersContext())[0];
  assert.equal(n('1 is distinct from 2'), '3');
  assert.equal(n('1 is distinct from 1'), '0');
  assert.equal(n('null is distinct from null'), '0');
  assert.equal(n('null is distinct from 1'), '3');
  assert.equal(n('null is not distinct from null'), '3');
  assert.equal(n('id is not distinct from 2'), '1');
});
