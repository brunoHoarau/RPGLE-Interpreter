// Littéraux hexadécimaux X'..' : octets bruts, même sens que le littéral caractère correspondant (réf. ILE RPG, « Hexadecimal Literals »)
const test = require('node:test');
const assert = require('node:assert/strict');
const { run, parse } = require('./helpers');
const NOT_SUPPORTED = /pas encore support/i;

test('X\'C1F2\' : deux octets, affectés à un CHAR (complété de blancs)', () => {
  assert.deepEqual(run(`
dcl-s c char(4);
c = x'C1F2';
dsply %char(%scan(x'F2' : c));
dsply %char(%len(%trim(c)));
if c = x'C1F2';
  dsply 'egal';
endif;
`), ['2', '2', 'egal']);
});

test('préfixe et chiffres insensibles à la casse', () => {
  assert.deepEqual(run(`
dcl-s c char(2);
c = X'c1F2';
if c = x'C1f2';
  dsply 'egal';
endif;
`), ['egal']);
});

test('INZ(X\'..\') et comparaison avec un octet de contrôle', () => {
  assert.deepEqual(run(`
dcl-s c char(1) inz(x'00');
dcl-s d char(1) inz(x'40');
if c = x'00';
  dsply 'nul';
endif;
if c <> d;
  dsply 'diff';
endif;
`), ['nul', 'diff']);
});

test('l\'apostrophe en hexadécimal n\'est pas doublée ; un littéral hexadécimal est un octet brut sur DSPLY du %SCAN', () => {
  assert.deepEqual(run(`
dcl-s c char(3);
c = x'412741';
dsply %char(%scan(x'27' : c));
`), ['2']);
});

test('nombre impair de chiffres, caractère non hexadécimal, littéral vide : erreur à l\'analyse', () => {
  assert.throws(() => parse(`dcl-s c char(2);\nc = x'C1F';`), /hexadécimal.*pair/i);
  assert.throws(() => parse(`dcl-s c char(2);\nc = x'G1';`), /hexadécimal/i);
  assert.throws(() => parse(`dcl-s c char(2);\nc = x'';`), /hexadécimal/i);
});

test('un identifiant x ou X n\'est pas pris pour un préfixe', () => {
  assert.deepEqual(run(`dcl-s x char(2) inz('ab');\ndsply x;`), ['ab']);
});

test('littéral hexadécimal en expression numérique (erreur de type) ou initialisant une zone numérique (refusé : pas encore supporté)', () => {
  assert.throws(() => run(`dcl-s n int(10);\nn = 1 + x'0A';`));
  assert.throws(() => parse(`dcl-s n int(10) inz(x'0A');`), NOT_SUPPORTED);
});
