// SQL : chaînes typées (réf. Db2 for i SQL : LEFT, RIGHT, CONCAT, REPEAT, SPACE, STRIP, LENGTH, opérateur de concaténation)
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { run } = require('./helpers');
const { parseExpression } = require(path.join(__dirname, '..', 'out', 'sql-engine', 'expression'));
const { evaluateExpression } = require(path.join(__dirname, '..', 'out', 'sql-engine', 'evaluate'));

const ev = text => evaluateExpression(parseExpression(text, new Set()), {}, { get: () => undefined, set() {} });
// Table à types déclarés : LIB CHAR(10), LONG VARCHAR(10) ; valeurs stockées sans bourrage
const typed = { programs: {}, tables: { ART: { columns: [{ name: 'LIB', type: 'CHAR(10)' }, { name: 'LONG', type: 'VARCHAR(10)' }, { name: 'QTE', type: 'INT' }], data: [{ LIB: 'ab', LONG: 'ab', QTE: 3 }] } } };
const HEAD = `dcl-s s varchar(60);\ndcl-s n int(10);\n`;
const sel = expr => run(HEAD + `exec sql select ${expr} into :s from art; dsply '[' + s + ']';`, typed);
const selN = expr => run(HEAD + `exec sql select ${expr} into :n from art; dsply %char(n);`, typed);

test('LEFT d\'un CHAR(n) : la longueur va jusqu\'à n, bourrage de blancs', () => {
  assert.deepEqual(sel('left(lib, 5)'), ['[ab   ]']);
  assert.deepEqual(sel('left(lib, 1)'), ['[a]']);
});

test('LEFT d\'un VARCHAR(n) : bourrage jusqu\'à la longueur demandée', () => {
  assert.deepEqual(sel('left(long, 5)'), ['[ab   ]']);
});

test('LEFT / RIGHT au-delà de l\'attribut de longueur : refusé', () => {
  assert.throws(() => sel('left(lib, 11)'), /pas encore support/i);
  assert.throws(() => sel('right(long, 11)'), /pas encore support/i);
  assert.throws(() => sel('left(lib, -1)'), /pas encore support/i);
});

test('RIGHT d\'un CHAR(n) : les blancs de bourrage comptent', () => {
  assert.deepEqual(sel('right(lib, 3)'), ['[   ]']);
  assert.deepEqual(sel('right(lib, 10)'), ['[ab        ]']);
});

test('RIGHT d\'un VARCHAR plus court que la longueur demandée : refusé (position du bourrage non documentée)', () => {
  assert.throws(() => sel('right(long, 5)'), /pas encore support/i);
  assert.deepEqual(sel('right(long, 2)'), ['[ab]']);
});

test('|| et CONCAT : un CHAR(n) garde son bourrage', () => {
  assert.deepEqual(sel("lib || 'X'"), ['[ab        X]']);
  assert.deepEqual(sel("concat(lib, 'X')"), ['[ab        X]']);
  assert.deepEqual(sel("long || 'X'"), ['[abX]']);
  assert.deepEqual(sel("'X' || lib || 'Y'"), ['[Xab        Y]']);
});

test('LENGTH d\'une expression : CHAR conserve n, VARCHAR la longueur réelle', () => {
  assert.deepEqual(selN("length(lib || 'X')"), ['11']);
  assert.deepEqual(selN("length(long || 'X')"), ['3']);
  assert.deepEqual(selN("length(left(lib, 5))"), ['5']);
  assert.deepEqual(selN("length(cast('ab' as char(6)))"), ['6']);
});

test('LENGTH d\'un nombre typé : octets de stockage', () => {
  assert.deepEqual(selN('length(qte)'), ['4']);
  assert.equal(ev('LENGTH(CAST(1 AS SMALLINT))'), 2);
  assert.equal(ev('LENGTH(CAST(1 AS BIGINT))'), 8);
  assert.equal(ev('LENGTH(CAST(1 AS DOUBLE))'), 8);
  assert.equal(ev('LENGTH(CAST(1.5 AS DECIMAL(7,2)))'), 4);
  assert.equal(ev('LENGTH(CAST(1.5 AS DECIMAL(6,2)))'), 4);
});

test('REPEAT : répète la chaîne, CHAR(n) avec son bourrage', () => {
  assert.equal(ev("REPEAT('ab', 3)"), 'ababab');
  assert.equal(ev("REPEAT('ab', 0)"), '');
  assert.equal(ev("REPEAT(CAST('a' AS CHAR(3)), 2)"), 'a  a  ');
  assert.equal(ev("REPEAT(NULL, 2)"), null);
  assert.equal(ev("REPEAT('a', NULL)"), null);
});

test('REPEAT refusé : nombre en premier argument, répétition négative, résultat trop long', () => {
  assert.throws(() => ev('REPEAT(5, 2)'), /pas encore support/i);
  assert.throws(() => ev("REPEAT('a', -1)"), /pas encore support/i);
  assert.throws(() => ev("REPEAT('a', 33000)"), /pas encore support/i);
  assert.throws(() => ev("REPEAT('ab', 3 - 1 + 2000)"), /pas encore support/i);
});

test('SPACE : n blancs', () => {
  assert.equal(ev('SPACE(5)'), '     ');
  assert.equal(ev('SPACE(2 - 2)'), '');
  assert.equal(ev('SPACE(NULL)'), null);
  assert.equal(ev("'a' || SPACE(2) || 'b'"), 'a  b');
});

test('SPACE refusé : constante 0, hors de 0..32740, chaîne, non entier', () => {
  assert.throws(() => ev('SPACE(0)'), /pas encore support/i);
  assert.throws(() => ev('SPACE(32741)'), /pas encore support/i);
  assert.throws(() => ev('SPACE(-1)'), /pas encore support/i);
  assert.throws(() => ev("SPACE('3')"), /pas encore support/i);
});

test('STRIP : synonyme de TRIM, avec mode et caractère', () => {
  assert.equal(ev("STRIP('  ab  ')"), 'ab');
  assert.equal(ev("STRIP('  ab  ', LEADING)"), 'ab  ');
  assert.equal(ev("STRIP('  ab  ', L)"), 'ab  ');
  assert.equal(ev("STRIP('  ab  ', T)"), '  ab');
  assert.equal(ev("STRIP('  ab  ', B)"), 'ab');
  assert.equal(ev("STRIP('xxabxx', BOTH, 'x')"), 'ab');
  assert.equal(ev("STRIP('xxabxx', TRAILING, 'x')"), 'xxab');
  assert.equal(ev('STRIP(NULL)'), null);
});

test('LEFT et RIGHT sur type inconnu : règles inchangées', () => {
  assert.equal(ev("LEFT('ABC', 2)"), 'AB');
  assert.throws(() => ev("LEFT('ABC', 5)"), /pas encore support/i);
});
