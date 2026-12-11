// Pointeurs et tableaux de DS dans le tas, SORTA / CLEAR / RESET / affectation sur les tableaux dont les éléments vivent dans le tas (réf. ILE RPG : %ADDR, SORTA, CLEAR, RESET)
const test = require('node:test');
const assert = require('node:assert/strict');
const { run, parse, customersContext } = require('./helpers');
const NOT_SUPPORTED = /pas encore support/i;

const RECS = `dcl-ds recs qualified dim(3);\n  code char(2);\n  qty packed(3:0);\nend-ds;\ndcl-s p pointer;\ndcl-ds cur qualified based(p);\n  code char(2);\n  qty packed(3:0);\nend-ds;\n`;
const FILL = `recs(1).code = 'A1';\nrecs(1).qty = 11;\nrecs(2).code = 'B2';\nrecs(2).qty = 22;\nrecs(3).code = 'C3';\nrecs(3).qty = 33;\n`;

test('%ADDR(ds(i)) : une DS basée sur ce pointeur est un alias de l\'élément, dans les deux sens', () => {
  assert.deepEqual(run(RECS + FILL + `
p = %addr(recs(2));
dsply cur.code;
dsply %char(cur.qty);
cur.qty = 99;
dsply %char(recs(2).qty);
recs(2).code = 'ZZ';
dsply cur.code;
`), ['B2', '22', '99', 'ZZ']);
});

test('%ADDR(ds(i)) : l\'arithmétique de pointeur saute d\'élément en élément (taille de la DS)', () => {
  assert.deepEqual(run(RECS + FILL + `
p = %addr(recs(1));
p += 4;
dsply cur.code;
p += 4;
dsply cur.code;
p -= 8;
dsply cur.code;
`), ['B2', 'C3', 'A1']);
});

test('%ADDR(ds(i).champ) : pointeur sur la sous-zone de l\'élément', () => {
  assert.deepEqual(run(RECS + `
dcl-s q pointer;
dcl-s n packed(3:0) based(q);
` + FILL + `
q = %addr(recs(3).qty);
dsply %char(n);
n = 5;
dsply %char(recs(3).qty);
`), ['33', '5']);
});

test('tableau de DS BASED(p) DIM(n) sur un bloc alloué', () => {
  assert.deepEqual(run(`
dcl-s p pointer;
dcl-ds tab qualified based(p) dim(3);
  code char(2);
  qty packed(3:0);
end-ds;
p = %alloc(12);
tab(1).code = 'AA';
tab(1).qty = 1;
tab(2).code = 'BB';
tab(2).qty = 22;
tab(3).code = 'CC';
tab(3).qty = 3;
dsply tab(2).code;
dsply %char(tab(2).qty);
dsply %char(%elem(tab));
`), ['BB', '22', '3']);
});

test('SORTA sur un tableau de DS dans le tas : les éléments sont déplacés entiers', () => {
  assert.deepEqual(run(RECS + `
recs(1).code = 'A1';
recs(1).qty = 30;
recs(2).code = 'B2';
recs(2).qty = 10;
recs(3).code = 'C3';
recs(3).qty = 20;
p = %addr(recs(1));
sorta recs(*).qty;
dsply recs(1).code;
dsply recs(2).code;
dsply recs(3).code;
dsply %char(cur.qty);
`), ['B2', 'C3', 'A1', '10']);
});

test('SORTA, CLEAR et RESET sur des tableaux CHAR et numériques dans le tas', () => {
  assert.deepEqual(run(`
dcl-s a int(10) dim(3);
dcl-s p pointer;
dcl-s v int(10) based(p);
a(1) = 30;
a(2) = 10;
a(3) = 20;
p = %addr(a);
sorta a;
dsply %char(a(1)) + ' ' + %char(a(2)) + ' ' + %char(a(3));
dsply %char(v);
sorta(d) a;
dsply %char(a(1)) + ' ' + %char(a(3));
clear a;
dsply %char(a(1)) + ' ' + %char(a(3));
`), ['10 20 30', '10', '30 10', '0 0']);
  assert.deepEqual(run(`
dcl-s c char(2) dim(3) inz('zz');
dcl-s p pointer;
dcl-s v char(2) based(p);
p = %addr(c);
c(2) = 'ab';
dsply v;
reset c;
dsply c(2);
dsply v;
`), ['zz', 'zz', 'zz']);
});

test('affectation d\'une DS à un élément de tableau dans le tas', () => {
  assert.deepEqual(run(RECS + `
dcl-ds src qualified;
  code char(2) inz('XX');
  qty packed(3:0) inz(7);
end-ds;
p = %addr(recs(1));
recs(2) = src;
dsply recs(2).code;
dsply %char(recs(2).qty);
`), ['XX', '7']);
});

test('refus explicites : tableau de DS dans le tas avec varchar ou DIM(*AUTO)', () => {
  assert.throws(() => run(`dcl-ds r qualified dim(2);\n  v varchar(5);\nend-ds;\ndcl-s p pointer;\np = %addr(r(1));`), NOT_SUPPORTED);
  assert.throws(() => parse(`dcl-s p pointer;\ndcl-ds t qualified based(p) dim(*auto : 5);\n  c char(2);\nend-ds;`), NOT_SUPPORTED);
});
