// Tableaux à données de compilation : CTDATA, sections **CTDATA en fin de source
const test = require('node:test');
const assert = require('node:assert/strict');
const { run, parse } = require('./helpers');
const NOT_SUPPORTED = /pas encore support/i;

test('CTDATA : un élément par enregistrement', () => {
  assert.deepEqual(run(`
dcl-s t char(5) dim(3) ctdata;
dsply t(1);
dsply t(2);
dsply t(3);
return;
**CTDATA t
abc
defgh
ij
`), ['abc', 'defgh', 'ij']);
});

test('CTDATA PERRCD(n) : plusieurs éléments par enregistrement', () => {
  assert.deepEqual(run(`
dcl-s t char(3) dim(4) ctdata perrcd(2);
dsply t(1);
dsply t(2);
dsply t(3);
dsply t(4);
return;
**CTDATA t
AAABBB
CCCDDD
`), ['AAA', 'BBB', 'CCC', 'DDD']);
});

test('CTDATA numérique : %ELEM et lecture en nombre', () => {
  assert.deepEqual(run(`
dcl-s n packed(3:0) dim(3) ctdata perrcd(3);
dcl-s i int(10);
dcl-s total int(10);
for i = 1 to %elem(n);
  total += n(i);
endfor;
dsply total;
return;
**CTDATA n
010020030
`), ['60']);
});

test('CTDATA : deux tableaux, sections dans un ordre quelconque, casse libre', () => {
  assert.deepEqual(run(`
dcl-s a char(2) dim(2) ctdata;
dcl-s b char(2) dim(2) ctdata;
dsply a(2);
dsply b(1);
return;
**ctdata B
b1
b2
**CTDATA a
a1
a2
`), ['a2', 'b1']);
});

test('CTDATA : moins d\'enregistrements que d\'éléments, le reste est à blanc', () => {
  assert.deepEqual(run(`
dcl-s t char(2) dim(3) ctdata;
dsply '[' + t(2) + ']';
return;
**CTDATA t
xx
`), ['[  ]']);
});

test('CTDATA : le tableau peut être modifié ensuite', () => {
  assert.deepEqual(run(`
dcl-s t char(2) dim(2) ctdata;
t(1) = 'zz';
dsply t(1);
dsply t(2);
return;
**CTDATA t
aa
bb
`), ['zz', 'bb']);
});

test('CTDATA : erreurs', () => {
  assert.throws(() => run(`dcl-s t char(2) dim(2) ctdata;\nreturn;`), /CTDATA.*T/);
  assert.throws(() => run(`dcl-s t char(2) dim(1) ctdata;\nreturn;\n**CTDATA t\naa\nbb\n`), /trop/i);
  assert.throws(() => run(`dcl-s t char(2) ctdata;\nreturn;\n**CTDATA t\naa\n`), /DIM/);
  assert.throws(() => run(`dcl-s t char(2) dim(1);\nreturn;\n**CTDATA u\naa\n`), /CTDATA.*U/);
});

test('refus : section ** autre que CTDATA, PERRCD invalide, ALT', () => {
  assert.throws(() => parse('dcl-s x int(10);\n**FTRANS\nabc\n'), NOT_SUPPORTED);
  assert.throws(() => parse('dcl-s t char(5) dim(3) ctdata perrcd(0);'), /PERRCD/);
  assert.throws(() => parse('dcl-s t char(5) dim(3) ctdata alt(u);'), NOT_SUPPORTED);
});

test('PERRCD sans CTDATA est une erreur', () => {
  assert.throws(() => parse('dcl-s t char(5) dim(3) perrcd(2);'), /PERRCD exige CTDATA/);
});
