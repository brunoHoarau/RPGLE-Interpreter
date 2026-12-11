// Pointeurs et tableaux numériques : %ADDR(arr(i)), tableau BASED(p) DIM(n) de packed, zoned, int, uns, float ; float en BASED / %ADDR (réf. ILE RPG : %ADDR, formats numériques)
const test = require('node:test');
const assert = require('node:assert/strict');
const { run, parse, customersContext } = require('./helpers');
const { encodeNumber, decodeNumber } = require('../out/num-codec');
const NOT_SUPPORTED = /pas encore support/i;

const hex = text => [...text].map(c => c.charCodeAt(0).toString(16).padStart(2, '0')).join('').toUpperCase();
const type = (typeName, length, decimals = 0) => ({ typeName, length, decimals });
const hexOf = (declarations, body, host) => run(`${declarations}\ndcl-s h char(20);\n${body}\nexec sql select hex(:${host}) into :h from customers where id = 1;\ndsply %trim(h);`, customersContext());

test('codec float : IEEE 754 gros-boutiste sur 4 ou 8 octets', () => {
  assert.equal(hex(encodeNumber(1.5, type('float', 8))), '3FF8000000000000');
  assert.equal(hex(encodeNumber(1.5, type('float', 4))), '3FC00000');
  assert.equal(hex(encodeNumber(-2, type('float', 8))), 'C000000000000000');
  assert.equal(decodeNumber(encodeNumber(-123.25, type('float', 8)), type('float', 8)), -123.25);
  assert.equal(decodeNumber(encodeNumber(0.5, type('float', 4)), type('float', 4)), 0.5);
});

test('float en BASED et %ADDR : alias de la zone, octets IEEE', () => {
  assert.deepEqual(run(`
dcl-s f float(8) inz(2.5);
dcl-s p pointer;
dcl-s g float(8) based(p);
p = %addr(f);
dsply %char(g);
g = -0.75;
dsply %char(f);
`), ['2.5', '-0.75'].map(v => run(`dcl-s f float(8) inz(${v});\ndsply %char(f);`)[0]));
  assert.deepEqual(hexOf(`dcl-s p pointer;\ndcl-s f float(8) based(p);`, `p = %alloc(8);\nf = 1.5;`, 'f'), ['3FF8000000000000']);
  assert.deepEqual(hexOf(`dcl-s p pointer;\ndcl-s f float(4) based(p);`, `p = %alloc(4);\nf = 1.5;`, 'f'), ['3FC00000']);
});

test('%ADDR(arr(i)) sur un tableau packed : alias de l\'élément, dans les deux sens', () => {
  assert.deepEqual(run(`
dcl-s a packed(5:0) dim(3);
dcl-s p pointer;
dcl-s v packed(5:0) based(p);
a(1) = 11;
a(2) = 22;
a(3) = 33;
p = %addr(a(2));
dsply %char(v);
v = 99;
dsply %char(a(2));
a(2) = 5;
dsply %char(v);
`), ['22', '99', '5']);
});

test('%ADDR(arr) sur un tableau int : l\'arithmétique de pointeur saute d\'élément en élément (4 octets)', () => {
  assert.deepEqual(run(`
dcl-s a int(10) dim(3);
dcl-s p pointer;
dcl-s v int(10) based(p);
dcl-s total int(10);
dcl-s i int(10);
a(1) = 10;
a(2) = 20;
a(3) = 30;
p = %addr(a);
for i = 1 to 3;
  total += v;
  p += 4;
endfor;
dsply %char(total);
`), ['60']);
});

test('tableau BASED(p) DIM(n) numérique sur un bloc alloué : octets IBM i, vus par une autre variable basée', () => {
  const decl = `dcl-s p pointer;\ndcl-s r pointer;\ndcl-s b int(10) based(p) dim(3);\ndcl-s w int(10) based(r);\n`;
  assert.deepEqual(hexOf(decl, `p = %alloc(12);\nb(1) = 1;\nb(2) = 258;\nb(3) = -1;\nr = p + 4;`, 'w'), ['00000102']);
  assert.deepEqual(run(decl + `p = %alloc(12);\nb(1) = 1;\nb(2) = 2;\nb(3) = 3;\ndsply %char(b(1) + b(2) + b(3));\ndsply %char(%elem(b));`), ['6', '3']);
});

test('tableaux BASED de zoned, uns et float', () => {
  assert.deepEqual(hexOf(`dcl-s p pointer;\ndcl-s r pointer;\ndcl-s z zoned(3:0) based(p) dim(2);\ndcl-s w zoned(3:0) based(r);`, `p = %alloc(6);\nz(1) = 123;\nz(2) = -625;\nr = p + 3;`, 'w'), ['F6F2D5']);
  assert.deepEqual(run(`dcl-s p pointer;\ndcl-s u uns(3) based(p) dim(2);\np = %alloc(2);\nu(1) = 200;\nu(2) = 7;\ndsply %char(u(1) + u(2));`), ['207']);
  assert.deepEqual(run(`dcl-s p pointer;\ndcl-s f float(8) based(p) dim(2);\np = %alloc(16);\nf(1) = 1.5;\nf(2) = 2.25;\ndsply %char(f(1) + f(2));`), [run(`dcl-s f float(8) inz(3.75);\ndsply %char(f);`)[0]]);
});

test('élément d\'un tableau numérique : index hors limites (121), octets invalides en packed (907)', () => {
  assert.throws(() => run(`dcl-s p pointer;\ndcl-s b int(10) based(p) dim(2);\np = %alloc(8);\ndsply %char(b(3));`), /hors des limites/);
  assert.throws(() => run(`dcl-s p pointer;\ndcl-s b packed(5:0) based(p) dim(2);\np = %alloc(6);\ndsply %char(b(1));`), /décimal|907/i);
});

test('refus explicites : tableau BASED varchar ou DIM(*AUTO), %ADDR de tableau varchar, opérations sur le tableau entier', () => {
  assert.throws(() => parse(`dcl-s p pointer;\ndcl-s b varchar(5) based(p) dim(2);`), NOT_SUPPORTED);
  assert.throws(() => parse(`dcl-s p pointer;\ndcl-s b int(10) based(p) dim(*auto : 5);`), NOT_SUPPORTED);
  assert.throws(() => run(`dcl-s a varchar(5) dim(2);\ndcl-s p pointer;\np = %addr(a(1));`), NOT_SUPPORTED);
  assert.throws(() => run(`dcl-s a int(10) dim(3);\ndcl-s p pointer;\np = %addr(a);\nsorta a;`), NOT_SUPPORTED);
});
