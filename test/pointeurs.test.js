// Pointeurs : POINTER, *NULL, %ALLOC / %REALLOC / DEALLOC, BASED, %ADDR (variables CHAR et DS de zones CHAR)
const test = require('node:test');
const assert = require('node:assert/strict');
const { run, parse } = require('./helpers');
const NOT_SUPPORTED = /pas encore support/i;

test('un pointeur vaut *NULL par défaut ; INZ(*NULL)', () => {
  assert.deepEqual(run(`
dcl-s p pointer;
dcl-s q pointer inz(*null);
if p = *null;
  dsply 'p nul';
endif;
if q = *null;
  dsply 'q nul';
endif;
`), ['p nul', 'q nul']);
});

test('%ALLOC, variable BASED, DEALLOC', () => {
  assert.deepEqual(run(`
dcl-s p pointer;
dcl-s buf char(5) based(p);
p = %alloc(5);
buf = 'hello';
dsply buf;
if p <> *null;
  dsply 'alloué';
endif;
dealloc p;
`), ['hello', 'alloué']);
});

test('DS BASED sur un bloc alloué', () => {
  assert.deepEqual(run(`
dcl-s p pointer;
dcl-ds rec based(p);
  id char(3);
  name char(5);
end-ds;
p = %alloc(8);
id = '001';
name = 'Bob';
dsply id;
dsply name;
`), ['001', 'Bob']);
});

test('deux pointeurs sur le même bloc : égaux, et la mémoire est partagée', () => {
  assert.deepEqual(run(`
dcl-s p pointer;
dcl-s q pointer;
dcl-s a char(3) based(p);
dcl-s b char(3) based(q);
p = %alloc(3);
q = p;
a = 'xyz';
dsply b;
if p = q;
  dsply 'égaux';
endif;
`), ['xyz', 'égaux']);
});

test('%ADDR d\'une variable CHAR : la variable basée en est un alias', () => {
  assert.deepEqual(run(`
dcl-s a char(5) inz('abcde');
dcl-s p pointer;
dcl-s v char(5) based(p);
p = %addr(a);
dsply v;
v = 'XYZ';
dsply a;
a = 'qrstu';
dsply v;
`), ['abcde', 'XYZ', 'qrstu']);
});

test('%ADDR d\'une DS et d\'une sous-zone', () => {
  assert.deepEqual(run(`
dcl-ds d;
  a char(2) inz('ab');
  b char(2) inz('cd');
end-ds;
dcl-s p pointer;
dcl-s q pointer;
dcl-s v char(4) based(p);
dcl-s w char(2) based(q);
p = %addr(d);
q = %addr(d.b);
dsply v;
dsply w;
v = 'wxyz';
dsply b;
w = '12';
dsply d;
`), ['abcd', 'cd', 'yz', 'wx12']);
});

test('%REALLOC conserve le contenu', () => {
  assert.deepEqual(run(`
dcl-s p pointer;
dcl-s small char(3) based(p);
dcl-s big char(6) based(p);
p = %alloc(3);
small = 'abc';
p = %realloc(p : 6);
big = 'abcdef';
dsply big;
p = %realloc(p : 3);
dsply small;
`), ['abcdef', 'abc']);
});

test('DEALLOC(N) remet le pointeur à *NULL', () => {
  assert.deepEqual(run(`
dcl-s p pointer;
p = %alloc(4);
dealloc(n) p;
if p = *null;
  dsply 'nul';
endif;
`), ['nul']);
});

test('pointeur passé par valeur à une procédure', () => {
  assert.deepEqual(run(`
dcl-s p pointer;
dcl-s buf char(3) based(p);
dcl-pr show;
  q pointer value;
end-pr;
p = %alloc(3);
buf = 'ok!';
show(p);
return;
dcl-proc show;
  dcl-pi *n;
    q pointer value;
  end-pi;
  dcl-s v char(3) based(q);
  dsply v;
end-proc;
`), ['ok!']);
});

test('accès par un pointeur *NULL : erreur', () => {
  assert.throws(() => run(`
dcl-s p pointer;
dcl-s v char(3) based(p);
dsply v;
`), /\*NULL/);
});

test('accès après DEALLOC : erreur', () => {
  assert.throws(() => run(`
dcl-s p pointer;
dcl-s v char(3) based(p);
p = %alloc(3);
dealloc p;
v = 'abc';
`), /libérée/);
});

test('accès au-delà de la zone allouée : erreur', () => {
  assert.throws(() => run(`
dcl-s p pointer;
dcl-s v char(5) based(p);
p = %alloc(3);
v = 'abcde';
`), /dépasse/);
});

test('%ALLOC hors limites : statut 425 ; DEALLOC de *NULL sans erreur ; double libération : 426', () => {
  assert.throws(() => run(`dcl-s p pointer; p = %alloc(0);`), /425/);
  assert.doesNotThrow(() => run(`dcl-s p pointer; dealloc p;`));
  assert.throws(() => run(`dcl-s p pointer; p = %alloc(2); dealloc p; dealloc p;`), /426/);
});

test('DEALLOC(EN) en erreur : intercepté, pointeur inchangé', () => {
  assert.deepEqual(run(`
dcl-s p pointer;
p = %alloc(2);
dealloc p;
dealloc(en) p;
dsply %error;
dsply %status;
if p <> *null;
  dsply 'inchangé';
endif;
`), ['true', '426', 'inchangé']);
});

test('refus explicites', () => {
  assert.throws(() => run(`dcl-s p pointer; dcl-s q pointer; p = p * q;`), NOT_SUPPORTED);
  assert.throws(() => run(`dcl-s p pointer; dsply p;`), /pointeur|incompatible/i);
  assert.throws(() => parse(`dcl-s p pointer(*proc);`), NOT_SUPPORTED);
  assert.throws(() => parse(`dcl-s p pointer; dcl-s n varchar(5) based(p);`), NOT_SUPPORTED);
  assert.throws(() => parse(`dcl-s p pointer; dcl-s v char(3) based(p) inz('a');`), /INZ/);
  assert.throws(() => run(`dcl-s n varchar(5); dcl-s p pointer; p = %addr(n);`), NOT_SUPPORTED);
  assert.throws(() => run(`dcl-s p pointer; p = 'abc';`), /incompatible|Affectation/i);
  assert.throws(() => run(`dcl-s v char(3) based(zz);`), /ZZ/);
  assert.throws(() => run(`dcl-s n char(3); dcl-s v char(3) based(n);`), /pointeur/i);
  assert.throws(() => parse(`dcl-ds d based(p); f varchar(5); end-ds;`), NOT_SUPPORTED);
});

test('arithmétique : p + n, p - n, p += n, p -= n', () => {
  assert.deepEqual(run(`
dcl-s a char(6) inz('abcdef');
dcl-s p pointer;
dcl-s q pointer;
dcl-s v char(2) based(q);
p = %addr(a);
q = p;
q += 2;
v = 'XY';
q = q + 2;
v = 'ZW';
q = q - 4;
dsply v;
q -= 0;
dsply a;
`), ['ab', 'abXYZW']);
});

test('arithmétique : la valeur lue à travers le pointeur déplacé', () => {
  assert.deepEqual(run(`
dcl-s a char(6) inz('abcdef');
dcl-s p pointer;
dcl-s q pointer;
dcl-s v char(2) based(q);
p = %addr(a);
q = p + 3;
dsply v;
q = 2 + p;
dsply v;
`), ['de', 'cd']);
});

test('différence de deux pointeurs du même bloc ; ordre', () => {
  assert.deepEqual(run(`
dcl-s p pointer;
dcl-s q pointer;
dcl-s n int(10);
p = %alloc(10);
q = p + 7;
n = q - p;
dsply n;
if p < q;
  dsply 'p avant q';
endif;
if q >= p;
  dsply 'q après p';
endif;
`), ['7', 'p avant q', 'q après p']);
});

test('boucle sur une zone par arithmétique', () => {
  assert.deepEqual(run(`
dcl-s a char(4) inz('wxyz');
dcl-s p pointer;
dcl-s c char(1) based(p);
dcl-s i int(10);
p = %addr(a);
for i = 1 to 4;
  dsply c;
  p += 1;
endfor;
`), ['w', 'x', 'y', 'z']);
});

test('arithmétique : *NULL, décimal, blocs différents, DEALLOC d\'un pointeur déplacé', () => {
  assert.throws(() => run(`dcl-s p pointer; p = p + 1;`), /NULL/);
  assert.throws(() => run(`dcl-s p pointer; p = %alloc(4); p = p + 1.5;`), /entier/);
  assert.throws(() => run(`dcl-s p pointer; dcl-s q pointer; dcl-s n int(10); p = %alloc(2); q = %alloc(2); n = p - q;`), /même zone|blocs/);
  assert.throws(() => run(`dcl-s p pointer; dcl-s q pointer; p = %alloc(2); q = %alloc(2); if p < q; endif;`), /même zone|blocs/);
  assert.throws(() => run(`dcl-s p pointer; p = %alloc(4); p += 1; dealloc p;`), /426/);
  assert.throws(() => run(`dcl-s p pointer; dcl-s v char(1) based(p); p = %alloc(2); p -= 1; v = 'a';`), /dépasse/);
});

test('DEALLOC et %REALLOC d\'un pointeur sur une variable du programme : 426, pointeur inchangé', () => {
  assert.deepEqual(run(`
dcl-s fld char(1);
dcl-s p pointer;
p = %addr(fld);
dealloc(en) p;
dsply %status;
if p <> *null;
  dsply 'inchangé';
endif;
`), ['426', 'inchangé']);
  assert.throws(() => run(`dcl-s fld char(1); dcl-s p pointer; p = %addr(fld); p = %realloc(p : 4);`), /426/);
});
