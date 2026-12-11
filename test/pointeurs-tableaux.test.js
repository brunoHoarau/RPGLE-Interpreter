// Pointeurs et tableaux CHAR : %ADDR(arr), %ADDR(arr(i)), tableau BASED(pointeur) DIM(n) (réf. ILE RPG : %ADDR, tableaux)
const test = require('node:test');
const assert = require('node:assert/strict');
const { run, parse } = require('./helpers');
const NOT_SUPPORTED = /pas encore support/i;

const HEAD = `dcl-s a char(3) dim(3);\ndcl-s p pointer;\ndcl-s v char(3) based(p);\ndcl-s i int(10);\na(1) = 'aaa';\na(2) = 'bbb';\na(3) = 'ccc';\n`;

test('%ADDR(arr(i)) : la variable basée est un alias de l\'élément, dans les deux sens', () => {
  assert.deepEqual(run(HEAD + `p = %addr(a(2));\ndsply v;\nv = 'xxx';\ndsply a(2);\na(2) = 'yyy';\ndsply v;`), ['bbb', 'xxx', 'yyy']);
});

test('%ADDR(arr(i)) : index variable', () => {
  assert.deepEqual(run(HEAD + `i = 3;\np = %addr(a(i));\ndsply v;`), ['ccc']);
});

test('%ADDR(arr) : adresse du premier élément ; l\'arithmétique de pointeur parcourt les éléments', () => {
  assert.deepEqual(run(HEAD + `p = %addr(a);\ndsply v;\np += 3;\ndsply v;\np = p + 3;\nv = 'zzz';\ndsply a(3);`), ['aaa', 'bbb', 'zzz']);
});

test('%ADDR(arr(1)) et %ADDR(arr) sont égaux ; les éléments sont contigus', () => {
  assert.deepEqual(run(HEAD + `dcl-s q pointer;\np = %addr(a);\nq = %addr(a(1));\nif p = q;\n  dsply 'egaux';\nendif;\nq = %addr(a(3));\nif q - p = 6;\n  dsply 'contigus';\nendif;`), ['egaux', 'contigus']);
});

test('%ADDR(arr(i)) hors limites : erreur d\'index (00121)', () => {
  assert.throws(() => run(HEAD + `i = 4;\np = %addr(a(i));`), /hors des limites/);
});

test('tableau BASED(p) DIM(n) sur un bloc alloué : éléments contigus dans le tas', () => {
  assert.deepEqual(run(`
dcl-s p pointer;
dcl-s q pointer;
dcl-s b char(3) based(p) dim(3);
dcl-s w char(3) based(q);
p = %alloc(9);
b(1) = 'one';
b(2) = 'two';
b(3) = 'thr';
q = p + 3;
dsply w;
w = 'TWO';
dsply b(2);
dsply %char(%elem(b));
`), ['two', 'TWO', '3']);
});

test('tableau BASED : pointeur *NULL ou index hors limites : erreur', () => {
  assert.throws(() => run(`dcl-s p pointer;\ndcl-s b char(3) based(p) dim(2);\ndsply b(1);`), /NULL|pointeur/i);
  assert.throws(() => run(`dcl-s p pointer;\ndcl-s b char(3) based(p) dim(2);\np = %alloc(6);\ndsply b(3);`), /hors des limites/);
});

test('refus explicites : %ADDR(arr(*)), BASED avec DIM(*AUTO), tableau entier d\'un tableau dans le tas', () => {
  assert.throws(() => run(HEAD + `p = %addr(a(*));`), NOT_SUPPORTED);
  assert.throws(() => parse(`dcl-s p pointer;\ndcl-s b char(3) based(p) dim(*auto : 5);`), NOT_SUPPORTED);
  assert.throws(() => run(HEAD + `p = %addr(a);\nsorta a;`), NOT_SUPPORTED);
  assert.throws(() => run(`dcl-s n packed(5:0) dim(2);\ndcl-s p pointer;\np = %addr(n(1));`), NOT_SUPPORTED);
});
