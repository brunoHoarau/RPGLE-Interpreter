// Pointeurs et VARCHAR : préfixe de longueur (UNS 2 ou 4 octets gros-boutiste) puis données ; %ADDR(v) = début du préfixe, %ADDR(v : *DATA) = données
// (réf. ILE RPG : formats de longueur variable, %ADDR)
const test = require('node:test');
const assert = require('node:assert/strict');
const { run, parse, customersContext } = require('./helpers');
const NOT_SUPPORTED = /pas encore support/i;

test('VARCHAR BASED sur un bloc alloué : valeur lue selon la longueur du préfixe, longueur et données vues par d\'autres variables basées', () => {
  assert.deepEqual(run(`
dcl-s p pointer;
dcl-s q pointer;
dcl-s r pointer;
dcl-s v varchar(10) based(p);
dcl-s len uns(5) based(q);
dcl-s data char(3) based(r);
p = %alloc(12);
v = 'abc';
dsply v;
dsply %char(%len(v));
q = p;
dsply %char(len);
r = p + 2;
dsply data;
`), ['abc', '3', '3', 'abc']);
});

test('%ADDR(v) : début du préfixe ; %ADDR(v : *DATA) : début des données ; écritures partagées dans les deux sens', () => {
  assert.deepEqual(run(`
dcl-s v varchar(10) inz('hello');
dcl-s p pointer;
dcl-s d pointer;
dcl-s len uns(5) based(p);
dcl-s data char(5) based(d);
p = %addr(v);
d = %addr(v : *data);
dsply %char(len);
dsply data;
data = 'HELLO';
dsply v;
len = 2;
dsply v;
v = 'xyz';
dsply %char(len);
`), ['5', 'hello', 'HELLO', 'HE', '3']);
});

test('préfixe de 4 octets : VARCHAR(n : 4)', () => {
  assert.deepEqual(run(`
dcl-s p pointer;
dcl-s q pointer;
dcl-s v varchar(10 : 4) based(p);
dcl-s len uns(10) based(q);
p = %alloc(14);
v = 'abcd';
q = p;
dsply %char(len);
dsply v;
`), ['4', 'abcd']);
});

test('longueur du préfixe supérieure à la taille déclarée : erreur 115', () => {
  assert.throws(() => run(`
dcl-s p pointer;
dcl-s len uns(5) based(p);
dcl-s v varchar(4) based(p);
p = %alloc(6);
len = 9;
dsply v;
`), /hors limites|115/i);
});

test('VARCHAR en sous-zone de DS BASED et en élément de tableau dans le tas', () => {
  assert.deepEqual(run(`
dcl-s p pointer;
dcl-ds rec qualified based(p);
  code char(2);
  name varchar(6);
end-ds;
p = %alloc(%size(rec));
rec.code = 'AB';
rec.name = 'Dupont';
dsply rec.code;
dsply rec.name;
dsply %char(%size(rec));
`), ['AB', 'Dupont', '10']);
  assert.deepEqual(run(`
dcl-s a varchar(5) dim(3);
dcl-s p pointer;
dcl-s v varchar(5) based(p);
a(1) = 'one';
a(2) = 'two';
a(3) = 'three';
p = %addr(a(2));
dsply v;
v = 'deux';
dsply a(2);
p += 7;
dsply v;
`), ['two', 'deux', 'three']);
});

test('refus explicites : %ADDR(x : *DATA) sur autre chose qu\'un VARCHAR, HEX d\'un VARCHAR', () => {
  assert.throws(() => run(`dcl-s c char(5);\ndcl-s p pointer;\np = %addr(c : *data);`), /VARCHAR/i);
  assert.throws(() => run(`dcl-s v varchar(5) inz('a');\ndcl-s p pointer;\ndcl-s h char(20);\nexec sql select hex(:v) into :h from customers where id = 1;`, customersContext()), NOT_SUPPORTED);
});
