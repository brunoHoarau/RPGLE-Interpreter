// SQL : fonction HEX (réf. Db2 for i SQL, HEX) sur une variable hôte numérique : octets de sa représentation RPG ;
// CHAR, VARCHAR, littéral, colonne, nombre non typé refusés (le texte n'est pas en EBCDIC dans l'interpréteur)
const test = require('node:test');
const assert = require('node:assert/strict');
const { run, customersContext } = require('./helpers');
const NOT_SUPPORTED = /pas encore support/i;

const ctx = () => customersContext();
const hex = (declaration, assignment, host = 'x') => run(
  `${declaration}\ndcl-s h char(20);\n${assignment}\nexec sql select hex(:${host}) into :h from customers where id = 1;\ndsply %trim(h);`, ctx());

test('HEX d\'un packed : chiffres BCD et quartet de signe, longueur du résultat double de celle des octets', () => {
  assert.deepEqual(hex('dcl-s x packed(5:2);', 'x = 123.45;'), ['12345F']);
  assert.deepEqual(hex('dcl-s x packed(5:2);', 'x = -123.45;'), ['12345D']);
  assert.deepEqual(hex('dcl-s x packed(4:0);', 'x = 7;'), ['00007F']);
});

test('HEX d\'un zoned, d\'un int et d\'un uns : octets IBM i (zone F, gros-boutiste)', () => {
  assert.deepEqual(hex('dcl-s x zoned(3:0);', 'x = -625;'), ['F6F2D5']);
  assert.deepEqual(hex('dcl-s x int(5);', 'x = 258;'), ['0102']);
  assert.deepEqual(hex('dcl-s x int(10);', 'x = -2;'), ['FFFFFFFE']);
  assert.deepEqual(hex('dcl-s x uns(3);', 'x = 200;'), ['C8']);
  assert.deepEqual(hex('dcl-s x int(20);', 'x = 1;'), ['0000000000000001']);
});

test('HEX d\'une zone basée : les octets écrits dans le tas par une autre vue', () => {
  assert.deepEqual(run(`
dcl-s p pointer;
dcl-s w int(5) based(p);
dcl-s q pointer;
dcl-s m packed(3:0) based(q);
dcl-s h char(8);
p = %alloc(2);
w = 258;
exec sql select hex(:w) into :h from customers where id = 1;
dsply %trim(h);
q = %alloc(2);
m = -12;
exec sql select hex(:m) into :h from customers where id = 1;
dsply %trim(h);
`, ctx()), ['0102', '012D']);
});

test('HEX : variable hôte CHAR, VARCHAR, littéral, colonne et nombre non typé refusés', () => {
  const sql = (decl, expr) => () => run(`${decl}\ndcl-s h char(40);\nexec sql select hex(${expr}) into :h from customers where id = 1;`, ctx());
  assert.throws(sql('dcl-s c char(2) inz(x\'C1F2\');', ':c'), NOT_SUPPORTED);
  assert.throws(sql('dcl-s c varchar(2) inz(\'ab\');', ':c'), NOT_SUPPORTED);
  assert.throws(sql('', "'AB'"), NOT_SUPPORTED);
  assert.throws(sql('', 'name'), NOT_SUPPORTED);
  assert.throws(sql('', '12'), NOT_SUPPORTED);
});
