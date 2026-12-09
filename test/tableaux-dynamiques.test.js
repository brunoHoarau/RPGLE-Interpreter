const test = require('node:test');
const assert = require('node:assert/strict');
const { run } = require('./helpers');

const each = (source, decl = '') => run(`dcl-s w varchar(20);
${decl}
for-each w in ${source};
  dsply w;
endfor;`);

test('%SPLIT : sans séparateur, coupe aux blancs ; blancs multiples, de tête et de queue ignorés', () => {
  assert.deepEqual(each(`%split('Monday Tuesday Wednesday')`), ['Monday', 'Tuesday', 'Wednesday']);
  assert.deepEqual(each(`%split('  a   b  ')`), ['a', 'b']);
  assert.deepEqual(each(`%split('a b' : *blanks)`), ['a', 'b']);
});

test('%SPLIT : chaque caractère du 2e opérande est un séparateur', () => {
  assert.deepEqual(each(`%split('abc.def-ghi' : '.-')`), ['abc', 'def', 'ghi']);
});

test('%SPLIT : séparateurs de tête, doubles et de queue ignorés sans *ALLSEP', () => {
  assert.deepEqual(each(`%split('.abc' : '.')`), ['abc']);
  assert.deepEqual(each(`%split('abc..def' : '.')`), ['abc', 'def']);
  assert.deepEqual(each(`%split('def.' : '.')`), ['def']);
  assert.deepEqual(each(`%split('..abc..def..' : '.')`), ['abc', 'def']);
});

test('%SPLIT *ALLSEP : tous les séparateurs comptent', () => {
  assert.deepEqual(each(`%split('.abc' : '.' : *allsep)`), ['', 'abc']);
  assert.deepEqual(each(`%split('abc..def' : '.' : *allsep)`), ['abc', '', 'def']);
  assert.deepEqual(each(`%split('def.' : '.' : *allsep)`), ['def', '']);
  assert.equal(each(`%split('..abc..def..' : '.' : *allsep)`).length, 7);
});

test('%SPLIT : chaîne vide = 0 élément ; que des séparateurs = 0 (ou N+1 vides avec *ALLSEP) ; séparateurs vides = 1 élément', () => {
  assert.deepEqual(each(`%split('')`), []);
  assert.deepEqual(each(`%split('...' : '.')`), []);
  assert.equal(each(`%split('...' : '.' : *allsep)`).length, 4);
  assert.deepEqual(each(`%split('a.b' : '')`), ['a.b']);
});

test('%LIST : parcours de valeurs littérales et de variables', () => {
  assert.deepEqual(each(`%list('red' : 'blue' : 'green')`), ['red', 'blue', 'green']);
  assert.deepEqual(each(`%list(a : b)`, `dcl-s a varchar(5) inz('x');
dcl-s b varchar(5) inz('y');`), ['x', 'y']);
});

test('%LIST de nombres : coercition vers le type de l\'item', () => {
  assert.deepEqual(run(`dcl-s n int(10);
for-each n in %list(1 : 2 : 3);
  dsply n;
endfor;`), ['1', '2', '3']);
});

test('tableau = %SPLIT / %LIST : remplit depuis le début, les éléments restants sont inchangés', () => {
  assert.deepEqual(run(`dcl-s names varchar(10) dim(4) inz('z');
dcl-s i int(10);
names = %split('Mary,Jane' : ',');
for i = 1 to 4;
  dsply names(i);
endfor;`), ['Mary', 'Jane', 'z', 'z']);
  assert.deepEqual(run(`dcl-s c varchar(10) dim(3);
c = %list('a' : 'b' : 'c');
dsply c(3);`), ['c']);
});

test('%SPLIT / %LIST : refus hors FOR-EACH et affectation de tableau', () => {
  assert.throws(() => run(`dcl-s a varchar(20);
a = %split('x y');`), /%SPLIT/);
  assert.throws(() => run(`dsply %elem(%list(1:2));`));
  assert.throws(() => run(`dcl-s t varchar(2) dim(2);
t = %split('a b c');`), /éléments/);
  assert.throws(() => run(`dcl-s t varchar(2) dim(*auto : 5);
t = %list('a');`), /AUTO/);
  assert.throws(() => run(`dcl-s w varchar(5);
for-each w in %list();
endfor;`), /%LIST/);
});
