// Opcode DUMP : exécuté si DEBUG est indiqué en ctl-opt ou avec l'extenseur (A) ; le simulateur écrit une ligne [DUMP]
const test = require('node:test');
const assert = require('node:assert/strict');
const { runRaw, parse } = require('./helpers');

const dumps = source => runRaw(source).filter(line => line.startsWith('[DUMP]'));

test('DUMP sans DEBUG : vérifié mais pas exécuté', () => {
  assert.deepEqual(dumps(`dump;`), []);
  assert.deepEqual(dumps(`ctl-opt debug(*no); dump;`), []);
});

test('DUMP avec DEBUG ou avec l\'extenseur (A)', () => {
  assert.equal(dumps(`ctl-opt debug; dump;`).length, 1);
  assert.equal(dumps(`ctl-opt debug(*yes); dump;`).length, 1);
  assert.equal(dumps(`dump(a);`).length, 1);
  assert.equal(dumps(`ctl-opt debug(*no); dump(a);`).length, 1);
});

test('DUMP : identifiant en titre (littéral, constante, variable)', () => {
  assert.deepEqual(dumps(`dump(a) 'Avant calcul';`), ['[DUMP] Avant calcul']);
  assert.deepEqual(dumps(`dcl-c T 'Titre'; dump(a) T;`), ['[DUMP] Titre']);
  assert.deepEqual(dumps(`dcl-s t char(10) inz('Var'); dump(a) t;`), ['[DUMP] Var']);
});

test('DUMP dans une procédure ; le programme continue', () => {
  const out = runRaw(`
dcl-pr p end-pr;
p();
dsply 'suite';
return;
dcl-proc p;
  dump(a);
end-proc;
`);
  assert.equal(out.filter(l => l.startsWith('[DUMP]')).length, 1);
  assert.ok(out.some(l => l.includes('suite')));
});

test('DUMP : nom de variable ou de procédure conservé', () => {
  assert.doesNotThrow(() => parse(`dcl-s dump char(1); dump = 'a';`));
});
