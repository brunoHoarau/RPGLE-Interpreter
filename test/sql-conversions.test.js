// SQL : conversions CAST, INTEGER, DEC, DOUBLE, DIGITS, CHAR, VARCHAR (réf. Db2 for i SQL : CAST specification, assignations numériques, DIGITS, CHAR)
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { parseExpression } = require(path.join(__dirname, '..', 'out', 'sql-engine', 'expression'));
const { evaluateExpression } = require(path.join(__dirname, '..', 'out', 'sql-engine', 'evaluate'));

const ev = text => evaluateExpression(parseExpression(text, new Set()), {}, { get: () => undefined, set() {} });
const sqlCode = text => { try { ev(text); } catch (e) { return e.sqlCode; } return undefined; };

test('CAST en entier : partie fractionnaire tronquée, jamais arrondie', () => {
  assert.equal(ev('CAST(7.9 AS INTEGER)'), 7);
  assert.equal(ev('CAST(-7.9 AS INT)'), -7);
  assert.equal(ev('CAST(0.9 AS BIGINT)'), 0);
  assert.equal(ev('CAST(12 AS SMALLINT)'), 12);
});

test('CAST en entier : dépassement -802', () => {
  assert.equal(sqlCode('CAST(2147483648 AS INTEGER)'), -802);
  assert.equal(sqlCode('CAST(40000 AS SMALLINT)'), -802);
  assert.equal(ev('CAST(2147483648 AS BIGINT)'), 2147483648);
});

test('CAST d\'une chaîne en nombre : blancs ignorés, forme invalide -420', () => {
  assert.equal(ev("CAST('42' AS INTEGER)"), 42);
  assert.equal(ev("CAST(' 12.7 ' AS INTEGER)"), 12);
  assert.equal(ev("CAST('1.5E2' AS DOUBLE)"), 150);
  assert.equal(sqlCode("CAST('abc' AS INTEGER)"), -420);
});

test('CAST en décimal : troncature à l\'échelle, dépassement -802', () => {
  assert.equal(ev('CAST(12.3456 AS DECIMAL(5,2))'), 12.34);
  assert.equal(ev('CAST(-0.999 AS DEC(3,2))'), -0.99);
  assert.equal(ev('CAST(5 AS NUMERIC(5,2))'), 5);
  assert.equal(ev('CAST(7.9 AS DECIMAL)'), 7);
  assert.equal(sqlCode('CAST(1234.5 AS DECIMAL(5,2))'), -802);
});

test('CAST en flottant et NULL typé', () => {
  assert.equal(ev('CAST(3 AS DOUBLE)'), 3);
  assert.equal(ev('CAST(3 AS FLOAT)'), 3);
  assert.equal(ev('CAST(NULL AS INTEGER)'), null);
});

test('CAST en CHAR / VARCHAR : bourrage, troncature des blancs seulement', () => {
  assert.equal(ev("CAST('AB' AS CHAR(4))"), 'AB  ');
  assert.equal(ev("CAST('AB' AS VARCHAR(4))"), 'AB');
  assert.equal(ev("CAST('AB   ' AS CHAR(2))"), 'AB');
  assert.throws(() => ev("CAST('ABCDEF' AS CHAR(3))"), /pas encore supporté/);
});

test('le type du CAST alimente l\'arithmétique : division entière', () => {
  assert.equal(ev('CAST(7 AS INTEGER) / 2'), 3);
  assert.equal(ev('CAST(7 AS DECIMAL(5,1)) / 2'), 3.5);
});

test('CAST refusé : numérique vers CHAR, types hors périmètre', () => {
  assert.throws(() => ev('CAST(5 AS CHAR(3))'), /pas encore supporté/);
  assert.throws(() => ev("CAST('2024-01-01' AS DATE)"), /pas encore supporté/);
  assert.throws(() => ev('CAST(5 AS REAL)'), /pas encore supporté/);
  assert.throws(() => ev('CAST(5 INTEGER)'), /pas encore supporté/);
});

test('fonctions de conversion INTEGER, SMALLINT, BIGINT, DEC, DOUBLE, FLOAT', () => {
  assert.equal(ev('INTEGER(7.9)'), 7);
  assert.equal(ev("INT('-12.5')"), -12);
  assert.equal(ev('SMALLINT(-3.9)'), -3);
  assert.equal(ev('BIGINT(2147483648)'), 2147483648);
  assert.equal(ev('DEC(12.3456, 5, 2)'), 12.34);
  assert.equal(ev('DECIMAL(7.9)'), 7);
  assert.equal(ev("DEC('3.14159', 5, 3)"), 3.141);
  assert.equal(ev('DOUBLE(3)'), 3);
  assert.equal(ev('FLOAT(3)'), 3);
  assert.equal(ev('INTEGER(NULL)'), null);
  assert.equal(sqlCode('INTEGER(2147483648)'), -802);
  assert.equal(sqlCode('DEC(1234.5, 5, 2)'), -802);
});

test('DEC : précision et échelle constantes entières obligatoires', () => {
  assert.throws(() => ev('DEC(1.5, 70, 2)'), /pas encore supporté/);
  assert.throws(() => ev('DEC(1.5, 3, 4)'), /pas encore supporté/);
});

test('DIGITS : valeur absolue sans signe ni point, zéros de tête selon le type', () => {
  assert.equal(ev('DIGITS(CAST(-6.28 AS DECIMAL(6,2)))'), '000628');
  assert.equal(ev('DIGITS(CAST(42 AS SMALLINT))'), '00042');
  assert.equal(ev('DIGITS(CAST(42 AS INTEGER))'), '0000000042');
  assert.equal(ev('DIGITS(CAST(-42 AS BIGINT))'), '0000000000000000042');
  assert.equal(ev('DIGITS(NULL)'), null);
  assert.throws(() => ev("DIGITS('12')"), /pas encore supporté/);
});

test('CHAR d\'un nombre : entier justifié à gauche (6/11/20), décimal sur 2+p', () => {
  assert.equal(ev('CHAR(CAST(-42 AS SMALLINT))'), '-42   ');
  assert.equal(ev('CHAR(CAST(42 AS INTEGER))'), '42         ');
  assert.equal(ev('CHAR(CAST(42 AS BIGINT))'), '42'.padEnd(20));
  assert.equal(ev('CHAR(CAST(12.5 AS DECIMAL(5,2)))'), '12.50'.padEnd(7));
  assert.equal(ev('CHAR(CAST(12 AS DECIMAL(5,0)))'), '12'.padEnd(7));
  assert.equal(ev('CHAR(CAST(-12.5 AS DECIMAL(5,2)))'), '-12.50'.padEnd(7));
  assert.equal(ev('VARCHAR(\'AB \')'), 'AB ');
});

test('CHAR refusé : flottant, décimal inférieur à 1 en valeur absolue, type inconnu, longueur', () => {
  assert.throws(() => ev('CHAR(CAST(1.5 AS DOUBLE))'), /pas encore supporté/);
  assert.throws(() => ev('CHAR(CAST(0.5 AS DECIMAL(3,2)))'), /pas encore supporté/);
  assert.throws(() => ev('CHAR(5, 3)'), /pas encore supporté/);
  assert.throws(() => ev('VARCHAR(CAST(5 AS INTEGER))'), /pas encore supporté/);
});
