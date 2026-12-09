const test = require('node:test');
const assert = require('node:assert/strict');
const { run } = require('./helpers');

const yes = expr => run(`dcl-s n int(10) inz(5);
dcl-s c char(3) inz('B');
dcl-s t int(10) dim(4);
dcl-s names char(3) dim(3);
dcl-s r ind;
t(1) = 3; t(2) = 5; t(3) = 7; t(4) = 9;
names(1) = 'A'; names(2) = 'B'; names(3) = 'C';
r = ${expr};
if r;
  dsply 'oui';
else;
  dsply 'non';
endif;`)[0];

test('IN tableau : vrai si une valeur égale, faux sinon', () => {
  assert.equal(yes('n in t'), 'oui');
  assert.equal(yes('6 in t'), 'non');
  assert.equal(yes('c in names'), 'oui');
  assert.equal(yes(`'Z' in names`), 'non');
});

test('IN %SUBARR : seule la portion est cherchée', () => {
  assert.equal(yes('3 in %subarr(t : 1 : 2)'), 'oui');
  assert.equal(yes('7 in %subarr(t : 1 : 2)'), 'non');
  assert.equal(yes('9 in %subarr(t : 3)'), 'oui');
});

test('IN %LIST : littéraux et variables', () => {
  assert.equal(yes('n in %list(1 : 5 : 9)'), 'oui');
  assert.equal(yes('n in %list(1 : 2)'), 'non');
  assert.equal(yes(`c in %list('A' : c)`), 'oui');
});

test('IN %RANGE : bornes comprises', () => {
  assert.equal(yes('n in %range(5 : 10)'), 'oui');
  assert.equal(yes('n in %range(1 : 5)'), 'oui');
  assert.equal(yes('n in %range(6 : 10)'), 'non');
  assert.equal(yes(`c in %range('A' : 'C')`), 'oui');
});

test('IN %RANGE sur des dates', () => {
  assert.deepEqual(run(`dcl-s d date(*iso) inz(d'2024-03-15');
if d in %range(d'2024-01-01' : d'2024-12-31');
  dsply 'dedans';
endif;
if d in %range(d'2025-01-01' : d'2025-12-31');
  dsply 'dehors';
endif;`), ['dedans']);
});

test('IN dans une condition : NOT entre parenthèses, AND, OR', () => {
  assert.deepEqual(run(`dcl-s n int(10) inz(5);
if not (n in %list(1 : 2));
  dsply 'a';
endif;
if n in %list(5) and n in %range(1 : 9);
  dsply 'b';
endif;
if n in %list(1) or n in %list(5);
  dsply 'c';
endif;`), ['a', 'b', 'c']);
});

test('IN tableau de DS : d(*).champ', () => {
  assert.deepEqual(run(`dcl-ds d qualified dim(3);
  code int(10);
end-ds;
dcl-s r ind;
d(1).code = 10; d(2).code = 20; d(3).code = 30;
r = 20 in d(*).code;
if r;
  dsply 'trouve';
endif;`), ['trouve']);
});

test('IN : types incompatibles, opérande non tableau, %RANGE hors IN, %SUBARR hors bornes', () => {
  assert.throws(() => run(`dcl-s t int(10) dim(2);
dcl-s r ind;
r = 'a' in t;`), /ncompatible|entre/);
  assert.throws(() => run(`dcl-s s int(10);
dcl-s r ind;
r = 1 in s;`), /tableau/);
  assert.throws(() => run(`dcl-s r int(10);
r = %range(1 : 2);`), /%RANGE/);
  assert.throws(() => run(`dcl-s t int(10) dim(2);
dcl-s r ind;
r = 1 in %subarr(t : 3 : 1);`), /121|hors/);
});
