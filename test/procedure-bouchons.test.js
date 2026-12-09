// Bouchons de procédure locale : context.procedureStubs remplace le corps d'une procédure du programme
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { run } = require('./helpers');
const { Interpreter } = require(path.join(__dirname, '..', 'out', 'interpreter'));
const { Lexer } = require(path.join(__dirname, '..', 'out', 'lexer'));
const { Parser } = require(path.join(__dirname, '..', 'out', 'parser'));

const SRC = `dcl-proc taxe;
  dcl-pi *n packed(7:2); montant packed(7:2) const; end-pi;
  return montant * 0.2;
end-proc;
dcl-proc cumul;
  dcl-pi *n; total packed(7:2); ajout packed(7:2) const; end-pi;
  total += ajout;
end-proc;
dcl-s t packed(7:2) inz(10);
`;
const ctx = stubs => ({ tables: {}, programs: {}, displays: {}, procedureStubs: stubs });

test('bouchon : la procédure du programme est remplacée, la valeur de retour est celle du bouchon', () => {
  const seen = [];
  const out = run(SRC + `dsply %char(taxe(100));`, ctx({ taxe: params => { seen.push(params); return 5; } }));
  assert.deepEqual(out, ['5.00']);
  assert.deepEqual(seen, [{ MONTANT: 100 }]);
});

test('bouchon : sans bouchon la vraie procédure s’exécute', () => {
  assert.deepEqual(run(SRC + `dsply %char(taxe(100));`, ctx({})), ['20.00']);
});

test('bouchon : un paramètre par référence modifié par le bouchon revient à l’appelant', () => {
  const out = run(SRC + `cumul(t : 5); dsply %char(t);`, ctx({ cumul: params => { params.TOTAL = 99; } }));
  assert.deepEqual(out, ['99.00']);
});

test('bouchon : un paramètre CONST modifié par le bouchon n’a aucun effet chez l’appelant', () => {
  const out = run(SRC + `cumul(t : 5); dsply %char(t);`, ctx({ cumul: params => { params.AJOUT = 1; } }));
  assert.deepEqual(out, ['10.00']);
});

test('bouchon : appels journalisés avec les paramètres', () => {
  const interpreter = new Interpreter(ctx({ taxe: () => 1 }), { readableDsply: true });
  interpreter.execute(new Parser(new Lexer(SRC + `taxe(10); taxe(t);`).tokenize()).parse());
  assert.deepEqual(interpreter.procedureCalls, [
    { procedure: 'taxe', args: [{ name: 'montant', value: 10 }] },
    { procedure: 'taxe', args: [{ name: 'montant', value: 10 }] },
  ]);
});

test('bouchon : refus explicites (procédure inconnue, retour manquant ou superflu)', () => {
  assert.throws(() => run(SRC, ctx({ inconnue: () => 1 })), /INCONNUE.*aucune procédure/);
  assert.throws(() => run(SRC + `dsply %char(taxe(1));`, ctx({ taxe: () => undefined })), /taxe.*valeur/i);
  assert.throws(() => run(SRC + `cumul(t : 1);`, ctx({ cumul: () => 3 })), /cumul.*valeur/i);
});

test('bouchon : valeur de retour de mauvais type refusée comme celle de la vraie procédure', () => {
  assert.throws(() => run(SRC + `dsply %char(taxe(1));`, ctx({ taxe: () => 'abc' })));
});
