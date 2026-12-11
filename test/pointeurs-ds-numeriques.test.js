// Pointeurs et DS à sous-zones numériques : DS BASED sur le tas, %ADDR(ds) et %ADDR(ds.champ), octets IBM i (réf. ILE RPG : %ADDR, formats numériques)
const test = require('node:test');
const assert = require('node:assert/strict');
const { run, parse, customersContext } = require('./helpers');
const NOT_SUPPORTED = /pas encore support/i;

const hexOf = (declarations, body, host) => run(`${declarations}\ndcl-s h char(20);\n${body}\nexec sql select hex(:${host}) into :h from customers where id = 1;\ndsply %trim(h);`, customersContext());

test('DS BASED à sous-zones CHAR, PACKED et INT sur un bloc alloué : lecture et écriture des sous-zones', () => {
  assert.deepEqual(run(`
dcl-s p pointer;
dcl-ds rec based(p);
  code char(3);
  qty packed(5:0);
  cnt int(5);
end-ds;
p = %alloc(%size(rec));
code = 'ABC';
qty = 123;
cnt = 258;
dsply code;
dsply %char(qty);
dsply %char(cnt);
`), ['ABC', '123', '258']);
});

test('DS BASED : les octets de chaque sous-zone sont ceux d\'IBM i, vus par des variables basées sur la même zone', () => {
  const decl = `dcl-s p pointer;\ndcl-s r pointer;\ndcl-ds rec based(p);\n  code char(3);\n  qty packed(5:0);\n  cnt int(5);\nend-ds;\ndcl-s q packed(5:0) based(r);\ndcl-s w int(5) based(r);\n`;
  const fill = `p = %alloc(%size(rec));\ncode = 'ABC';\nqty = 123;\ncnt = 258;\n`;
  assert.deepEqual(hexOf(decl, fill + `r = p + 3;`, 'q'), ['00123F']);
  assert.deepEqual(hexOf(decl, fill + `r = p + 6;`, 'w'), ['0102']);
});

test('%ADDR(ds) : une DS ordinaire à sous-zones numériques partage ses octets avec les variables basées', () => {
  assert.deepEqual(run(`
dcl-ds rec;
  qty packed(5:0) inz(123);
  cnt int(5) inz(258);
end-ds;
dcl-s p pointer;
dcl-s r pointer;
dcl-s s pointer;
dcl-s q packed(5:0) based(r);
dcl-s w int(5) based(s);
p = %addr(rec);
r = p;
dsply %char(q);
q = 7;
dsply %char(qty);
s = p + 3;
dsply %char(w);
w = 5;
dsply %char(cnt);
`), ['123', '7', '258', '5']);
});

test('%ADDR(ds.champ) numérique : pointeur sur les octets de la sous-zone', () => {
  assert.deepEqual(run(`
dcl-ds rec qualified;
  code char(2) inz('ab');
  qty packed(5:0) inz(99);
end-ds;
dcl-s p pointer;
dcl-s q packed(5:0) based(p);
p = %addr(rec.qty);
dsply %char(q);
q = 1;
dsply %char(rec.qty);
dsply rec.code;
`), ['99', '1', 'ab']);
});

test('DS mixte vue comme un CHAR : les sous-zones CHAR sont lues telles quelles', () => {
  assert.deepEqual(run(`
dcl-ds rec;
  code char(3) inz('XYZ');
  qty packed(3:0) inz(12);
end-ds;
dcl-s p pointer;
dcl-s whole char(5) based(p);
p = %addr(rec);
dsply %subst(whole : 1 : 3);
`), ['XYZ']);
});

test('octets invalides écrits par une vue CHAR : la lecture de la sous-zone packed donne l\'erreur 907', () => {
  assert.throws(() => run(`
dcl-ds rec;
  qty packed(3:0) inz(12);
end-ds;
dcl-s p pointer;
dcl-s raw char(2) based(p);
p = %addr(rec);
raw = 'AA';
dsply %char(qty);
`), /décimal|907/i);
});

test('première affectation à une sous-zone numérique d\'une DS BASED sur un bloc neuf', () => {
  assert.deepEqual(run(`
dcl-s p pointer;
dcl-ds rec based(p);
  qty packed(5:0);
end-ds;
p = %alloc(3);
qty = 5;
dsply %char(qty);
`), ['5']);
});

test('refus explicites : DS BASED ou %ADDR(ds) avec une sous-zone float, varchar, date ou DS imbriquée', () => {
  assert.throws(() => parse(`dcl-s p pointer;\ndcl-ds d based(p);\n  f float(8);\nend-ds;`), NOT_SUPPORTED);
  assert.throws(() => run(`dcl-ds d;\n  v varchar(5);\nend-ds;\ndcl-s p pointer;\np = %addr(d);`), NOT_SUPPORTED);
  assert.throws(() => run(`dcl-ds d;\n  dt date;\nend-ds;\ndcl-s p pointer;\np = %addr(d);`), NOT_SUPPORTED);
});
