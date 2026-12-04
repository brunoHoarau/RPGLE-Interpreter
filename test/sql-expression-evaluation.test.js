const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { parseExpression } = require(path.join(__dirname, '..', 'out', 'sql-engine', 'expression'));
const { evaluateExpression } = require(path.join(__dirname, '..', 'out', 'sql-engine', 'evaluate'));

const hv = vars => ({ get: n => vars[n], set() {} });
const ev = (text, row = {}, vars = {}) => evaluateExpression(parseExpression(text, new Set(Object.keys(row).map(k => k.toUpperCase()))), row, hv(vars));

test('arithmétique : priorité, signe, NULL propagé', () => {
  assert.equal(ev('1 + 2 * 3'), 7);
  assert.equal(ev('-(2 + 3)'), -5);
  assert.equal(ev('0.1 + 0.2'), 0.3);
  assert.equal(ev('1 + NULL'), null);
});

test('colonnes (casse libre) et variables hôtes', () => {
  assert.equal(ev('price * 2', { Price: 5 }), 10);
  assert.equal(ev(':n + 1', {}, { n: 4 }), 5);
});

test('logique ternaire AND, OR, NOT', () => {
  assert.equal(ev('NULL = 1'), null);
  assert.equal(ev('NULL = 1 AND 1 = 2'), false);
  assert.equal(ev('NULL = 1 AND 1 = 1'), null);
  assert.equal(ev('NULL = 1 OR 1 = 1'), true);
  assert.equal(ev('NULL = 1 OR 1 = 2'), null);
  assert.equal(ev('NOT (NULL = 1)'), null);
  assert.equal(ev('NOT (1 = 2)'), true);
});

test('comparaisons : blancs de fin ignorés, IS NULL jamais inconnu', () => {
  assert.equal(ev("'AB  ' = 'AB'"), true);
  assert.equal(ev('3 >= 3'), true);
  assert.equal(ev('x IS NULL', { x: null }), true);
  assert.equal(ev('x IS NOT NULL', { x: null }), false);
});

test('LIKE, IN, BETWEEN en logique ternaire', () => {
  assert.equal(ev("'ABC' LIKE 'A%'"), true);
  assert.equal(ev("NULL LIKE 'A%'"), null);
  assert.equal(ev('2 IN (1, 2)'), true);
  assert.equal(ev('3 IN (1, NULL)'), null);
  assert.equal(ev('3 NOT IN (1, NULL)'), null);
  assert.equal(ev('3 NOT IN (1, 2)'), true);
  assert.equal(ev('2 BETWEEN 1 AND 3'), true);
  assert.equal(ev('2 BETWEEN NULL AND 3'), null);
  assert.equal(ev('5 BETWEEN NULL AND 3'), false);
});

test('UPPER, LOWER et alias UCASE, LCASE', () => {
  assert.equal(ev("UPPER('abc ')"), 'ABC ');
  assert.equal(ev("UCASE('abc')"), 'ABC');
  assert.equal(ev("LOWER('ABC')"), 'abc');
  assert.equal(ev('UPPER(NULL)'), null);
});

test('TRIM, LTRIM, RTRIM', () => {
  assert.equal(ev("TRIM('  a b  ')"), 'a b');
  assert.equal(ev("TRIM(LEADING FROM '  a  ')"), 'a  ');
  assert.equal(ev("TRIM(TRAILING FROM '  a  ')"), '  a');
  assert.equal(ev("TRIM(BOTH '*' FROM '**a**')"), 'a');
  assert.equal(ev("LTRIM('  a ')"), 'a ');
  assert.equal(ev("RTRIM('  a ')"), '  a');
  assert.equal(ev('TRIM(NULL)'), null);
});

test('LENGTH et concaténation (NULL propagé, blancs conservés)', () => {
  assert.equal(ev("LENGTH('abc')"), 3);
  assert.equal(ev('LENGTH(NULL)'), null);
  assert.equal(ev("'a ' || 'b'"), 'a b');
  assert.equal(ev("'ABC' || NULL"), null);
});

test('SUBSTR : base 1, longueur optionnelle, hors bornes = SQLCODE -138', () => {
  assert.equal(ev("SUBSTR('ABCDEF', 2, 3)"), 'BCD');
  assert.equal(ev("SUBSTR('ABCDEF', 4)"), 'DEF');
  assert.equal(ev("SUBSTR('ABC', NULL)"), null);
  for (const text of ["SUBSTR('ABC', 0)", "SUBSTR('ABC', 4)", "SUBSTR('ABC', 2, 3)"]) {
    assert.throws(() => ev(text), e => e.sqlCode === -138 && e.sqlState === '22011');
  }
});

test('SUBSTR avec longueur 0 : chaîne vide, position jusqu à longueur + 1', () => {
  assert.equal(ev("SUBSTR('ABC', 1, 0)"), '');
  assert.equal(ev("SUBSTR('ABC', 4, 0)"), '');
  assert.equal(ev("SUBSTR('', 1, 0)"), '');
  for (const text of ["SUBSTR('ABC', 0, 0)", "SUBSTR('ABC', 5, 0)", "SUBSTR('ABC', 1, -1)"]) {
    assert.throws(() => ev(text), e => e.sqlCode === -138 && e.sqlState === '22011');
  }
});

test('COALESCE : premier non NULL, évaluation court-circuitée', () => {
  assert.equal(ev('COALESCE(NULL, NULL, 3, 4)'), 3);
  assert.equal(ev('COALESCE(NULL, NULL)'), null);
  assert.equal(ev("COALESCE('a', SUBSTR('x', 9))"), 'a');
});

test('fonction inconnue refusée', () => {
  assert.throws(() => ev("REPLACE('a', 'b', 'c')"), /REPLACE/);
});

test('CASE recherché : première condition vraie, NULL sans ELSE, branche non retenue non évaluée', () => {
  assert.equal(ev("CASE WHEN 1 = 2 THEN 'a' WHEN 2 = 2 THEN 'b' ELSE 'c' END"), 'b');
  assert.equal(ev("CASE WHEN 1 = 2 THEN 'a' END"), null);
  assert.equal(ev("CASE WHEN NULL = 1 THEN 'a' ELSE 'c' END"), 'c');
  assert.equal(ev("CASE WHEN 1 = 1 THEN 'ok' ELSE SUBSTR('x', 9) END"), 'ok');
});

test('CASE simple : comparaison à l\'opérande, NULL ne correspond jamais', () => {
  assert.equal(ev("CASE x WHEN 1 THEN 'un' WHEN 2 THEN 'deux' ELSE 'autre' END", { x: 2 }), 'deux');
  assert.equal(ev("CASE x WHEN NULL THEN 'nul' ELSE 'autre' END", { x: null }), 'autre');
});

test('CASE imbriqué dans une expression', () => {
  assert.equal(ev("UPPER(CASE WHEN 1 = 1 THEN 'a' END) || 'b'"), 'Ab');
  assert.throws(() => ev('CASE WHEN 1 = 1 THEN 2'), /pas encore support/);
});
