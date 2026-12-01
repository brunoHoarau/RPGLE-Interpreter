// EVAL-CORR : affectation des sous-zones de même nom entre deux structures de données
const test = require('node:test');
const assert = require('node:assert/strict');
const { run, parse } = require('./helpers');
const NOT_SUPPORTED = /pas encore support/i;

test('EVAL-CORR copie les sous-zones de même nom, les autres restent inchangées', () => {
  assert.deepEqual(run(`
    dcl-ds a qualified;
      num int(10) inz(1);
      nom char(5) inz('aa');
      seul char(3) inz('xyz');
    end-ds;
    dcl-ds b qualified;
      nom char(5) inz('bbbbb');
      num int(10) inz(9);
      autre char(2) inz('zz');
    end-ds;
    eval-corr a = b;
    dsply a.num;
    dsply a.nom;
    dsply a.seul;
    *inlr = *on;
  `), ['9', 'bbbbb', 'xyz']);
});

test('EVAL-CORR : types numériques et caractères de tailles différentes, coercition par sous-zone', () => {
  assert.deepEqual(run(`
    dcl-ds a qualified;
      n packed(5:0);
      t char(3);
      v varchar(10);
    end-ds;
    dcl-ds b qualified;
      n int(10) inz(23456);
      t char(6) inz('abcdef');
      v char(4) inz('wxyz');
    end-ds;
    eval-corr a = b;
    dsply a.n;
    dsply a.t;
    dsply a.v;
    *inlr = *on;
  `), ['23456', 'abc', 'wxyz']);
});

test('EVAL-CORR : une sous-zone de même nom mais de type incompatible est ignorée', () => {
  assert.deepEqual(run(`
    dcl-ds a qualified;
      x int(10) inz(5);
      y char(2) inz('ok');
    end-ds;
    dcl-ds b qualified;
      x char(3) inz('abc');
      y char(2) inz('no');
    end-ds;
    eval-corr a = b;
    dsply a.x;
    dsply a.y;
    *inlr = *on;
  `), ['5', 'no']);
});

test('EVAL-CORR avec des éléments de DS tableau', () => {
  assert.deepEqual(run(`
    dcl-ds t qualified dim(2);
      num int(10);
      nom char(3);
    end-ds;
    dcl-ds s qualified;
      nom char(3) inz('abc');
      num int(10) inz(4);
    end-ds;
    eval-corr t(2) = s;
    s.num = 8;
    s.nom = 'xyz';
    eval-corr s = t(2);
    dsply t(2).num;
    dsply t(2).nom;
    dsply t(1).num;
    dsply s.num;
    *inlr = *on;
  `), ['4', 'abc', '0', '4']);
});

test('EVAL-CORR : la source est lue avant toute écriture (même DS des deux côtés)', () => {
  assert.deepEqual(run(`
    dcl-ds t qualified dim(2);
      a int(10);
    end-ds;
    t(1).a = 3;
    eval-corr t(2) = t(1);
    dsply t(2).a;
    *inlr = *on;
  `), ['3']);
});

test('EVAL-CORR : cibles et sources invalides sont refusées', () => {
  assert.throws(() => run(`dcl-s x int(10); dcl-ds b; n int(10); end-ds; eval-corr x = b;`), /structure de données/i);
  assert.throws(() => run(`dcl-s x int(10); dcl-ds a; n int(10); end-ds; eval-corr a = x;`), /structure de données/i);
  assert.throws(() => run(`dcl-ds a; n int(10); end-ds; eval-corr a = a + 1;`), /EVAL-CORR/i);
  assert.throws(() => run(`dcl-ds a; n int(10); end-ds; eval-corr inconnue = a;`), /non déclarée/i);
});

test('EVAL-CORR : aucune sous-zone commune est une erreur à la compilation IBM i (refusée)', () => {
  assert.throws(() => run(`
    dcl-ds a qualified; x int(10); end-ds;
    dcl-ds b qualified; y int(10); end-ds;
    eval-corr a = b;
  `), /aucune sous-zone/i);
});

test('EVAL-CORR est accepté par le parseur', () => {
  assert.doesNotThrow(() => parse(`dcl-ds a qualified; x int(10); end-ds; dcl-ds b qualified; x int(10); end-ds; eval-corr a = b;`));
});

test('EVAL-CORR : dépassement de capacité d’une sous-zone comme EVAL (RNX0103)', () => {
  assert.throws(() => run(`
    dcl-ds a qualified; n packed(3:0); end-ds;
    dcl-ds b qualified; n int(10) inz(123456); end-ds;
    eval-corr a = b;
  `), /RNX0103/);
});
