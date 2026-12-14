// %BITAND, %BITOR, %BITXOR, %BITNOT (réf. ILE RPG : %BITAND, %BITNOT, %BITOR, %BITXOR)
const test = require('node:test');
const assert = require('node:assert/strict');
const { run, parse } = require('./helpers');
const NOT_SUPPORTED = /pas encore support/i;

test('opérations bit à bit sur des entiers', () => {
  const out = run(`
    dcl-s a int(10) inz(12);
    dcl-s b int(10) inz(10);
    dcl-s c int(10) inz(1);
    dsply %bitand(a : b);
    dsply %bitor(a : 3);
    dsply %bitxor(a : 5);
    dsply %bitand(a : b : 6);
    dsply %bitor(a : b : c);
    dsply %bitand(12 : 10);
    dsply %bitxor(15 : 5);
  `);
  assert.deepEqual(out, ['8', '15', '9', '0', '15', '8', '10']);
});

test('%BITNOT : la longueur du type donne la largeur', () => {
  const out = run(`
    dcl-s i int(10);
    dcl-s s int(5) inz(5);
    dcl-s u3 uns(3) inz(5);
    dcl-s u5 uns(5);
    dcl-s u10 uns(10);
    dsply %bitnot(i);
    dsply %bitnot(s);
    dsply %bitnot(u3);
    dsply %bitnot(u5);
    dsply %bitnot(u10);
  `);
  assert.deepEqual(out, ['-1', '-6', '250', '65535', '4294967295']);
});

test('entier négatif : complément à deux sur sa longueur', () => {
  const out = run(`
    dcl-s a int(10) inz(-1);
    dcl-s b int(10) inz(-8);
    dsply %bitand(a : 255);
    dsply %bitor(b : 1);
    dsply %bitxor(b : a);
  `);
  assert.deepEqual(out, ['255', '-7', '7']);
});

test('opérandes de longueurs différentes : remplissage à gauche par des zéros', () => {
  const out = run(`
    dcl-s s5 int(5) inz(-1);
    dcl-s u10 uns(10) inz(4294967295);
    dcl-s s3 int(3) inz(-1);
    dcl-s u5 uns(5);
    dsply %bitand(s5 : u10);
    dsply %bitor(s3 : u5);
    dcl-s u3 uns(3) inz(128);
    dsply %bitor(u3 : u5);
  `);
  assert.deepEqual(out, ['65535', '255', '128']);
});

test('éléments de tableau et sous-zones comme opérandes', () => {
  const out = run(`
    dcl-s t int(10) dim(2) inz(6);
    dcl-ds d qualified;
      f uns(10) inz(3);
    end-ds;
    dsply %bitand(t(1) : d.f);
    dsply %bitor(t(2) : d.f);
  `);
  assert.deepEqual(out, ['2', '7']);
});

test('littéraux hexadécimaux : octets, remplissage à droite', () => {
  const out = run(`
    dcl-s ok ind;
    ok = %bitand(x'FF0F' : x'0FF0') = x'0F00';
    dsply ok;
    ok = %bitor(x'F000' : x'0F00') = x'FF00';
    dsply ok;
    ok = %bitxor(x'FFFF' : x'0FF0') = x'F00F';
    dsply ok;
    ok = %bitnot(x'0007') = x'FFF8';
    dsply ok;
    ok = %bitand(x'FF' : x'0F0F') = x'0F0F';
    dsply ok;
    ok = %bitor(x'F0' : x'0F0F') = x'FF0F';
    dsply ok;
    ok = %bitxor(x'FF' : x'0F0F') = x'F00F';
    dsply ok;
  `);
  assert.deepEqual(out, Array(7).fill('true'));
});

test('arité : %BITNOT 1, %BITXOR 2, %BITAND et %BITOR au moins 2', () => {
  assert.throws(() => parse(`dcl-s a int(10); a = %bitnot(a : a);`), /attend 1 argument/);
  assert.throws(() => parse(`dcl-s a int(10); a = %bitxor(a : a : a);`), /attend 2 arguments/);
  assert.throws(() => parse(`dcl-s a int(10); a = %bitand(a);`), /au moins 2 arguments/);
  assert.throws(() => parse(`dcl-s a int(10); a = %bitor(a);`), /au moins 2 arguments/);
});

test('opérandes refusés : caractères non hexadécimaux, décimaux, expressions, types mélangés', () => {
  assert.throws(() => run(`dcl-s c char(1); dcl-s r char(1); r = %bitand(c : x'80');`), NOT_SUPPORTED);
  assert.throws(() => run(`dcl-s p packed(5); dcl-s i int(10); i = %bitand(p : 1);`), NOT_SUPPORTED);
  assert.throws(() => run(`dcl-s f float(8); dcl-s i int(10); i = %bitand(f : 1);`), NOT_SUPPORTED);
  assert.throws(() => run(`dcl-s a int(10); dcl-s i int(10); i = %bitand(a + 1 : 1);`), NOT_SUPPORTED);
  assert.throws(() => run(`dcl-s a int(10); dcl-s i int(10); i = %bitand(a : x'01');`), /types incompatibles/i);
});
