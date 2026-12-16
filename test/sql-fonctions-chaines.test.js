const test = require('node:test');
const assert = require('node:assert/strict');
const { run, customersContext } = require('./helpers');

const valeur = (expr, type = 'varchar(50)') => run(`
  dcl-s r ${type};
  exec sql select ${expr} into :r from customers fetch first 1 row only;
  dsply r;
`, customersContext())[0];

const refuse = expr => assert.throws(() => valeur(expr), /pas encore supporté/);

test('LEFT et RIGHT renvoient les premiers et derniers caractères', () => {
  assert.equal(valeur("left('ABCDEF', 2)"), 'AB');
  assert.equal(valeur("right('ABCDEF', 3)"), 'DEF');
  assert.equal(valeur('left(name, 3)'), 'Dup');
  assert.equal(valeur("left('ABC', 0)"), '');
  assert.equal(valeur("right('ABCABC', 0)"), '');
});

test('LEFT et RIGHT plus longs que la chaîne ou négatifs sont refusés (remplissage ou erreur selon l\'attribut de longueur)', () => {
  refuse("left('ABC', 5)");
  refuse("right('ABC', 5)");
  refuse("left('ABC', -1)");
});

test('CONCAT équivaut à ||', () => {
  assert.equal(valeur("concat('AB', 'CD')"), 'ABCD');
  assert.equal(valeur("concat(name, city)"), 'DupontParis');
});

test('REPLACE remplace toutes les occurrences, casse respectée', () => {
  assert.equal(valeur("replace('abcabc', 'b', 'X')"), 'aXcaXc');
  assert.equal(valeur("replace('abcabc', 'b', '')"), 'acac');
  assert.equal(valeur("replace('abc', 'z', 'X')"), 'abc');
  assert.equal(valeur("replace('aBc', 'b', 'X')"), 'aBc');
});

test('REPLACE : argument nul donne null, chaîne cherchée vide refusée', () => {
  refuse("replace('abc', '', 'X')");
});

test('POSSTR(source, recherche) et LOCATE(recherche, source)', () => {
  assert.equal(valeur("posstr('ABCDEF', 'CD')", 'int(10)'), '3');
  assert.equal(valeur("posstr('ABCDEF', 'Z')", 'int(10)'), '0');
  assert.equal(valeur("locate('CD', 'ABCDEF')", 'int(10)'), '3');
  assert.equal(valeur("locate('Z', 'ABCDEF')", 'int(10)'), '0');
});

test('POSSTR et LOCATE : recherche vide donne 1, source vide donne 0', () => {
  assert.equal(valeur("posstr('ABC', '')", 'int(10)'), '1');
  assert.equal(valeur("posstr('', 'A')", 'int(10)'), '0');
  assert.equal(valeur("locate('', 'ABC')", 'int(10)'), '1');
});

test('LOCATE avec position de départ', () => {
  assert.equal(valeur("locate('A', 'ABCABC', 2)", 'int(10)'), '4');
  assert.equal(valeur("locate('A', 'ABCABC', 5)", 'int(10)'), '0');
  assert.equal(valeur("locate('A', 'ABCABC', 1)", 'int(10)'), '1');
});

test('LOCATE : départ nul, négatif ou après la fin de la chaîne refusé', () => {
  refuse("locate('A', 'ABC', 0)");
  refuse("locate('A', 'ABC', 9)");
});

test('SUBSTRING tolère un départ hors de la chaîne, contrairement à SUBSTR', () => {
  assert.equal(valeur("substring('ABCDEF', 2, 3)"), 'BCD');
  assert.equal(valeur("substring('ABCDEF', 4)"), 'DEF');
  assert.equal(valeur("substring('ABCDEF', 5, 10)"), 'EF');
  assert.equal(valeur("substring('ABCDEF', -1, 4)"), 'AB');
  assert.equal(valeur("substring('ABCDEF', 9, 2)"), '');
});

test('SUBSTRING avec une longueur négative est refusé', () => {
  refuse("substring('ABC', 1, -1)");
});

test('Fonctions de chaîne : argument nul donne null', () => {
  const n = expr => run(`
    dcl-s r varchar(20) inz('x');
    dcl-s i int(5);
    exec sql select ${expr} into :r :i from customers fetch first 1 row only;
    dsply i;
  `, customersContext())[0];
  for (const e of ["left(nullif('a','a'), 1)", "right(nullif('a','a'), 1)", "concat(nullif('a','a'), 'b')",
    "replace(nullif('a','a'), 'a', 'b')", "posstr(nullif('a','a'), 'a')", "locate('a', nullif('a','a'))",
    "substring(nullif('a','a'), 1, 1)"]) assert.equal(n(e), '-1', e);
});
