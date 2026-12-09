// ON-EXIT : section de nettoyage d'une procédure, exécutée à chaque fin (normale ou anormale)
const test = require('node:test');
const assert = require('node:assert/strict');
const { run, parse } = require('./helpers');
const NOT_SUPPORTED = /pas encore support/i;

test('ON-EXIT s\'exécute après le corps, indicateur à *OFF', () => {
  assert.deepEqual(run(`
dcl-pr work end-pr;
work();
return;
dcl-proc work;
  dcl-s abnormal ind;
  dsply 'corps';
on-exit abnormal;
  dsply 'sortie';
  dsply abnormal;
end-proc;
`), ['corps', 'sortie', 'false']);
});

test('RETURN dans le corps : la section s\'exécute et la valeur est conservée', () => {
  assert.deepEqual(run(`
dcl-pr f int(10) end-pr;
dcl-s r int(10);
r = f();
dsply r;
return;
dcl-proc f int(10);
  return 7;
on-exit;
  dsply 'nettoyage';
end-proc;
`), ['nettoyage', '7']);
});

test('RETURN dans ON-EXIT remplace la valeur retournée', () => {
  assert.deepEqual(run(`
dcl-pr f int(10) end-pr;
dcl-s r int(10);
r = f();
dsply r;
return;
dcl-proc f int(10);
  return 7;
on-exit;
  return 9;
end-proc;
`), ['9']);
});

test('fin anormale : la section s\'exécute, indicateur à *ON, l\'erreur se propage', () => {
  assert.deepEqual(run(`
dcl-pr work end-pr;
dcl-s z int(10);
monitor;
  work();
on-error;
  dsply 'erreur reçue';
endmon;
return;
dcl-proc work;
  dcl-s abnormal ind;
  dcl-s z int(10);
  z = 1 / 0;
on-exit abnormal;
  dsply abnormal;
end-proc;
`), ['true', 'erreur reçue']);
});

test('RETURN dans ON-EXIT après une fin anormale : sans effet, l\'erreur continue', () => {
  assert.throws(() => run(`
dcl-pr f int(10) end-pr;
dcl-s r int(10);
r = f();
return;
dcl-proc f int(10);
  dcl-s z int(10);
  z = 1 / 0;
  return 1;
on-exit;
  return 9;
end-proc;
`), /Division par z/);
});

test('exception dans ON-EXIT : après une fin normale elle devient l\'erreur ; après une erreur elle est ignorée', () => {
  assert.throws(() => run(`
dcl-pr work end-pr;
work();
return;
dcl-proc work;
  dcl-s n packed(5:2);
on-exit;
  n = %sqrt(-1);
end-proc;
`), /0101|négati/i);
  assert.throws(() => run(`
dcl-pr work end-pr;
work();
return;
dcl-proc work;
  dcl-s z int(10);
  dcl-s n packed(5:2);
  z = 1 / 0;
on-exit;
  n = %sqrt(-1);
end-proc;
`), /Division par z/);
});

test('les variables locales sont visibles dans ON-EXIT', () => {
  assert.deepEqual(run(`
dcl-pr work end-pr;
work();
return;
dcl-proc work;
  dcl-s msg char(5) inz('local');
  msg = 'fin';
on-exit;
  dsply msg;
end-proc;
`), ['fin']);
});

test('ON-EXIT : instructions interdites et emplacement', () => {
  for (const bad of ['dump;', 'exsr s;', 'goto t;', 'reset x;', 'tag t;']) {
    assert.throws(() => parse(`
dcl-proc p;
  dcl-s x char(1);
on-exit;
  ${bad}
end-proc;
`), /ON-EXIT/, bad);
  }
  assert.throws(() => parse(`on-exit; dsply 'x';`), NOT_SUPPORTED);
  assert.throws(() => parse(`
dcl-proc p;
on-exit;
  dcl-s late char(1);
end-proc;
`), /ON-EXIT|déclaration/i);
});
