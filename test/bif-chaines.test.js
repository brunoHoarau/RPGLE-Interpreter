const test = require('node:test');
const assert = require('node:assert/strict');
const { run } = require('./helpers');

const statusOf = expr => run(`dcl-s r varchar(50);
monitor;
  r = ${expr};
on-error;
  dsply %char(%status);
endmon;`)[0];

test('%XLATE traduit chaque caractère de from en celui de même rang de to', () => {
  assert.deepEqual(run(`dsply %xlate('abc':'ABC':'cabane');`), ['CABAne']);
});

test('%XLATE : les caractères de from sans correspondant dans to restent inchangés', () => {
  assert.deepEqual(run(`dsply %xlate('abc':'X':'cabane');`), ['cXbXne']);
});

test('%XLATE : un caractère répété dans from prend la première correspondance', () => {
  assert.deepEqual(run(`dsply %xlate('aa':'XY':'banane');`), ['bXnXne']);
});

test('%XLATE avec position de départ', () => {
  assert.deepEqual(run(`dsply %xlate('a':'X':'banane':3);`), ['banXne']);
});

test('%XLATE garde la longueur d\'une zone char fixe', () => {
  assert.deepEqual(run(`dcl-s c char(6) inz('ab');
dcl-s r varchar(8);
r = %xlate(' ':'.':c) + '|';
dsply r;`), ['ab....|']);
});

test('%XLATE : position de départ hors de la chaîne → statut 00100', () => {
  assert.deepEqual(statusOf(`%xlate('a':'b':'abc':4)`), '100');
  assert.deepEqual(statusOf(`%xlate('a':'b':'abc':0)`), '100');
});

test('%SCANRPL remplace toutes les occurrences', () => {
  assert.deepEqual(run(`dsply %scanrpl('an':'AN':'banane et ananas');`), ['bANANe et ANANas']);
});

test('%SCANRPL : remplacement par une chaîne plus longue ou vide', () => {
  assert.deepEqual(run(`dsply %scanrpl('a':'oo':'cadeau');`), ['coodeoou']);
  assert.deepEqual(run(`dsply %scanrpl('-':'':'01-02-03');`), ['010203']);
});

test('%SCANRPL : occurrences non chevauchantes, de gauche à droite', () => {
  assert.deepEqual(run(`dsply %scanrpl('aa':'b':'aaaaa');`), ['bba']);
});

test('%SCANRPL avec position de départ et longueur', () => {
  assert.deepEqual(run(`dsply %scanrpl('a':'X':'aaaaaa':2);`), ['aXXXXX']);
  assert.deepEqual(run(`dsply %scanrpl('a':'X':'aaaaaa':2:3);`), ['aXXXaa']);
});

test('%SCANRPL : une occurrence qui déborde de la plage n\'est pas remplacée', () => {
  assert.deepEqual(run(`dsply %scanrpl('ab':'X':'abababab':1:3);`), ['Xababab']);
});

test('%SCANRPL : position ou longueur hors de la chaîne → statut 00100', () => {
  assert.deepEqual(statusOf(`%scanrpl('a':'b':'abc':4)`), '100');
  assert.deepEqual(statusOf(`%scanrpl('a':'b':'abc':2:3)`), '100');
  assert.deepEqual(statusOf(`%scanrpl('a':'b':'abc':0)`), '100');
});

test('%SUBST lu : position ou longueur hors de la chaîne → statut 00100', () => {
  assert.deepEqual(statusOf(`%subst('abc':0)`), '100');
  assert.deepEqual(statusOf(`%subst('abc':4)`), '100');
  assert.deepEqual(statusOf(`%subst('abc':2:3)`), '100');
  assert.deepEqual(run(`dsply %subst('Hello World':5+2:10-7);`), ['Wor']);
});

test('%SCAN : position de départ et longueur de la plage (résultat dans la chaîne entière)', () => {
  assert.deepEqual(run(`dsply %scan('a':'banana':3);`), ['4']);
  assert.deepEqual(run(`dsply %scan('a':'banana':2:1);`), ['2']);
  assert.deepEqual(run(`dsply %scan('n':'banana':1:2);`), ['0']);
});

test('%SCANR : dernière position du motif, plage facultative', () => {
  assert.deepEqual(run(`dsply %scanr('/':'/a/b/c.txt');`), ['5']);
  assert.deepEqual(run(`dsply %scanr('.':'/a.b/c':5);`), ['0']);
  assert.deepEqual(run(`dsply %scanr('a':'banana':1:4);`), ['4']);
  assert.deepEqual(run(`dsply %scanr('z':'banana');`), ['0']);
});

test('%CHECKR : dernière position hors du comparateur, 0 si aucune', () => {
  assert.deepEqual(run(`dsply %checkr('0123456789':'123abc');`), ['6']);
  assert.deepEqual(run(`dsply %checkr('0123456789':'123abc':3);`), ['0']);
  assert.deepEqual(run(`dsply %checkr('abc':'12abc':5);`), ['2']);
  assert.deepEqual(run(`dsply %checkr('ab':'abab');`), ['0']);
});

test('%CONCAT : séparateur, *BLANK(S) et *NONE', () => {
  assert.deepEqual(run(`dsply %concat(', ':'cat':'dog':'eel');`), ['cat, dog, eel']);
  assert.deepEqual(run(`dsply %concat(*blanks:'cat':'dog');`), ['cat dog']);
  assert.deepEqual(run(`dsply %concat(*none:'cat':'dog');`), ['catdog']);
});

test('%SQRT : entier, décimal et racine de zéro ; négatif → statut 00101', () => {
  assert.deepEqual(run(`dcl-s p packed(9:2);
p = %sqrt(239874);
dsply p;`), ['489.76']);
  assert.deepEqual(run(`dsply %int(%sqrt(16));`), ['4']);
  assert.equal(statusOf('%sqrt(-1)'), '101');
});

test('%DECPOS : décimales d\'une variable ou d\'un produit (constante)', () => {
  assert.deepEqual(run(`dcl-s p7 packed(7:3);
dcl-s s9 zoned(9:5);
dsply %decpos(p7);
dsply %decpos(s9);
dsply %decpos(p7 * s9);`), ['3', '5', '8']);
});

test('*NONE hors de %CONCAT est refusé', () => {
  assert.throws(() => run(`dcl-s a varchar(5);
a = *none;`), /\*NONE/);
});
