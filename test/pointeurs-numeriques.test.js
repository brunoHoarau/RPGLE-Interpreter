// Pointeurs et zones numériques : packed, zoned, int, uns en BASED / %ADDR, codage binaire IBM i (réf. ILE RPG : formats numériques)
const test = require('node:test');
const assert = require('node:assert/strict');
const { run, parse } = require('./helpers');
const { encodeNumber, decodeNumber } = require('../out/num-codec');
const NOT_SUPPORTED = /pas encore support/i;

const hex = text => [...text].map(c => c.charCodeAt(0).toString(16).padStart(2, '0')).join('').toUpperCase();
const type = (typeName, length, decimals = 0) => ({ typeName, length, decimals });

test('codec packed : 2 chiffres par octet, signe F ou D dans le quartet de poids faible', () => {
  assert.equal(hex(encodeNumber(21544, type('packed', 5))), '21544F');
  assert.equal(hex(encodeNumber(123.45, type('packed', 5, 2))), '12345F');
  assert.equal(hex(encodeNumber(-123.45, type('packed', 5, 2))), '12345D');
  assert.equal(hex(encodeNumber(7, type('packed', 4))), '00007F');   // nombre pair de chiffres : quartet de tête à zéro
  assert.equal(decodeNumber(encodeNumber(-123.45, type('packed', 5, 2)), type('packed', 5, 2)), -123.45);
  assert.equal(decodeNumber(String.fromCharCode(0x12, 0x3C), type('packed', 3)), 123);   // C : positif
});

test('codec zoned : un octet par chiffre, zone F, signe dans la zone du dernier octet', () => {
  assert.equal(hex(encodeNumber(-625, type('zoned', 3))), 'F6F2D5');   // exemple de la référence : X'F6F2D5'
  assert.equal(hex(encodeNumber(625, type('zoned', 5))), 'F0F0F6F2F5');
  assert.equal(decodeNumber(encodeNumber(-62.5, type('zoned', 4, 1)), type('zoned', 4, 1)), -62.5);
});

test('codec int et uns : binaire gros-boutiste, complément à deux pour int', () => {
  assert.equal(hex(encodeNumber(258, type('int', 5))), '0102');
  assert.equal(hex(encodeNumber(-2, type('int', 10))), 'FFFFFFFE');
  assert.equal(hex(encodeNumber(200, type('uns', 3))), 'C8');
  assert.equal(hex(encodeNumber(-1, type('int', 3))), 'FF');
  assert.equal(decodeNumber(encodeNumber(-123456, type('int', 10)), type('int', 10)), -123456);
  assert.equal(decodeNumber(encodeNumber(2 ** 40, type('int', 20)), type('int', 20)), 2 ** 40);
  assert.equal(decodeNumber(String.fromCharCode(0xFF, 0xFF), type('uns', 5)), 65535);
});

test('codec : octets invalides (quartet > 9, signe invalide) = erreur de données décimales 907', () => {
  assert.throws(() => decodeNumber('\x00\x00\x00', type('packed', 5)), e => e.status === 907);
  assert.throws(() => decodeNumber('\x1A\x2F', type('packed', 3)), e => e.status === 907);
  assert.throws(() => decodeNumber('\xF1\xFA\xF3', type('zoned', 3)), e => e.status === 907);
});

test('%ADDR d\'une variable numérique : la variable basée en est un alias, dans les deux sens', () => {
  assert.deepEqual(run(`
dcl-s n packed(5:2) inz(123.45);
dcl-s p pointer;
dcl-s m packed(5:2) based(p);
p = %addr(n);
dsply %char(m);
m = -1.5;
dsply %char(n);
n = 9.99;
dsply %char(m);
`), ['123.45', '-1.50', '9.99']);
});

test('int : binaire gros-boutiste, deux variables basées sur la même zone voient les mêmes octets', () => {
  assert.deepEqual(run(`
dcl-s p pointer;
dcl-s q pointer;
dcl-s w int(5) based(p);
dcl-s hi uns(3) based(q);
p = %alloc(2);
w = 258;
q = p;
dsply %char(hi);
q += 1;
dsply %char(hi);
`), ['1', '2']);
});

test('lecture d\'octets invalides en packed : erreur de données décimales (907)', () => {
  assert.throws(() => run(`dcl-s p pointer;\ndcl-s n packed(5:0) based(p);\np = %alloc(3);\ndsply %char(n);`), /décimal|907/i);
  assert.throws(() => run(`
dcl-s p pointer;
dcl-s z zoned(3:0) based(p);
dcl-s k packed(5:0) based(p);
p = %alloc(3);
z = 123;
dsply %char(k);
`), /décimal|907/i);
});

test('première affectation à un packed basé sur un bloc neuf (octets x\'00\' invalides) : pas de lecture préalable', () => {
  assert.deepEqual(run(`
dcl-s p pointer;
dcl-s n packed(5:0) based(p);
p = %alloc(3);
n = 42;
dsply %char(n);
`), ['42']);
});

test('zone de nombres dans un bloc alloué : parcours par arithmétique de pointeur', () => {
  assert.deepEqual(run(`
dcl-s p pointer;
dcl-s base pointer;
dcl-s v int(10) based(p);
dcl-s i int(10);
dcl-s total int(10);
base = %alloc(12);
p = base;
for i = 1 to 3;
  v = i * 10;
  p += 4;
endfor;
p = base;
for i = 1 to 3;
  total += v;
  p += 4;
endfor;
dsply %char(total);
`), ['60']);
});

test('valeur hors limites du type basé : erreur de dépassement comme pour une variable ordinaire', () => {
  assert.throws(() => run(`dcl-s p pointer;\ndcl-s w int(5) based(p);\np = %alloc(2);\nw = 70000;`), /70000|dépass|overflow|limite/i);
});

test('refus explicites : float, varchar, date basés ; %ADDR d\'un flottant', () => {
  assert.throws(() => parse(`dcl-s p pointer; dcl-s f float(8) based(p);`), NOT_SUPPORTED);
  assert.throws(() => parse(`dcl-s p pointer; dcl-s v varchar(5) based(p);`), NOT_SUPPORTED);
  assert.throws(() => parse(`dcl-s p pointer; dcl-s d date based(p);`), NOT_SUPPORTED);
  assert.throws(() => run(`dcl-s f float(8); dcl-s p pointer; p = %addr(f);`), NOT_SUPPORTED);
});
