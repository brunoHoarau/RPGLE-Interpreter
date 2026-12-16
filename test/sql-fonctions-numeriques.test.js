// SQL : fonctions numériques scalaires (réf. Db2 for i SQL : MOD, SIGN, CEILING, FLOOR, ROUND, TRUNCATE, POWER, SQRT)
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { run } = require('./helpers');
const { parseExpression } = require(path.join(__dirname, '..', 'out', 'sql-engine', 'expression'));
const { evaluateExpression } = require(path.join(__dirname, '..', 'out', 'sql-engine', 'evaluate'));

const ev = text => evaluateExpression(parseExpression(text, new Set()), {}, { get: () => undefined, set() {} });
const sqlCode = text => { try { ev(text); } catch (e) { return e.sqlCode; } return undefined; };
const refuse = text => assert.throws(() => ev(text), /pas encore supporté/, text);

test('MOD : reste de la division tronquée, signe du premier argument', () => {
  assert.equal(ev('mod(7, 2)'), 1);
  assert.equal(ev('mod(-7, 2)'), -1);
  assert.equal(ev('mod(7, -2)'), 1);
  assert.equal(ev('mod(6, 3)'), 0);
});

test('MOD décimal (exemples de la référence) : 5 mod 2.20 = 0.60, 5.50 mod 2.0 = 1.50', () => {
  assert.equal(ev('mod(5, 2.20)'), 0.6);
  assert.equal(ev('mod(5.50, 2.0)'), 1.5);
});

test('MOD par zéro : SQLCOD -801 ; argument nul : null', () => {
  assert.equal(sqlCode('mod(7, 0)'), -801);
  assert.equal(sqlCode('mod(7.5, 0.0)'), -801);
  assert.equal(ev('mod(null, 2)'), null);
});

test('SIGN', () => {
  assert.equal(ev('sign(-5)'), -1);
  assert.equal(ev('sign(0)'), 0);
  assert.equal(ev('sign(2.5)'), 1);
  assert.equal(ev('sign(null)'), null);
});

test('CEIL, CEILING et FLOOR', () => {
  assert.equal(ev('ceil(2.1)'), 3);
  assert.equal(ev('ceiling(-2.1)'), -2);
  assert.equal(ev('ceil(5)'), 5);
  assert.equal(ev('floor(2.9)'), 2);
  assert.equal(ev('floor(-2.1)'), -3);
  assert.equal(ev('floor(-0.5)'), -1);
});

test('ROUND (exemples de la référence) : demi arrondi en s\'éloignant de zéro', () => {
  assert.deepEqual([2, 1, 0, -1, -2, -3, -4].map(n => ev(`round(873.726, ${n})`)), [873.73, 873.7, 874, 870, 900, 1000, 0]);
  assert.deepEqual([ev('round(3.5, 0)'), ev('round(3.1, 0)'), ev('round(-3.1, 0)'), ev('round(-3.5, 0)')], [4, 3, -3, -4]);
  assert.equal(ev('round(2.675, 2)'), 2.68);
  assert.equal(ev('round(3.5)'), 4);
});

test('TRUNCATE et TRUNC : troncature vers zéro', () => {
  assert.equal(ev('truncate(873.726, 2)'), 873.72);
  assert.equal(ev('trunc(-873.726, 1)'), -873.7);
  assert.equal(ev('truncate(873.726, -1)'), 870);
  assert.equal(ev('truncate(748.58, -4)'), 0);
  assert.equal(ev('truncate(873.726)'), 873);
});

test('ROUND et TRUNCATE : argument nul donne null', () => {
  assert.equal(ev('round(null, 2)'), null);
  assert.equal(ev('truncate(2.5, null)'), null);
});

test('POWER et POW : double ; 0 puissance 0 vaut 1', () => {
  assert.equal(ev('power(2, 3)'), 8);
  assert.equal(ev('pow(2, 0)'), 1);
  assert.equal(ev('power(0, 0)'), 1);
  assert.equal(ev('power(2, -1)'), 0.5);
  assert.equal(ev('power(-2, 3)'), -8);
  assert.equal(ev('power(2, 0.5)'), Math.sqrt(2));
});

test('POWER hors domaine (0 puis négatif, négatif puis non entier) : refusé', () => {
  refuse('power(0, -1)');
  refuse('power(-2, 0.5)');
});

test('SQRT : double, argument négatif refusé', () => {
  assert.equal(ev('sqrt(16)'), 4);
  assert.equal(ev('sqrt(2)'), Math.sqrt(2));
  assert.equal(ev('sqrt(0)'), 0);
  refuse('sqrt(-1)');
});

test('chaîne en argument (conversion en flottant non simulée) : refusée', () => {
  refuse("sign('1')");
  refuse("ceil('1.5')");
  refuse("sqrt('4')");
  refuse("power('2', 3)");
});

const ART = { programs: {}, tables: { ART: { columns: [
  { name: 'QTE', type: 'INTEGER' }, { name: 'PU', type: 'DECIMAL(7,2)' }, { name: 'X' },
], data: [{ QTE: 7, PU: 10.5, X: 7 }] } } };
const sel = expr => {
  const [code, value] = run(`dcl-s r packed(15:6);\nexec sql select ${expr} into :r from art;\ndsply %char(sqlcod);\ndsply %char(r);`, ART);
  return [code, String(Number(value))];
};

test('colonnes typées : MOD, ROUND et TRUNCATE', () => {
  assert.deepEqual(sel('mod(qte, 4)'), ['0', '3']);
  assert.deepEqual(sel('mod(pu, 4)'), ['0', '2.5']);
  assert.deepEqual(sel('round(pu, 0)'), ['0', '11']);
  assert.deepEqual(sel('truncate(pu, 0)'), ['0', '10']);
});

test('le type du résultat se propage : la division suivante suit les règles du type', () => {
  assert.deepEqual(sel('abs(-7) / 2'), ['0', '3']);
  assert.deepEqual(sel('mod(qte, 4) / 2'), ['0', '1']);
  assert.deepEqual(sel('ceil(pu) / 2'), ['0', '5.5']);
  assert.deepEqual(sel('round(pu, 0) / 4'), ['0', '2.75']);
  assert.deepEqual(sel('sqrt(16) / 2'), ['0', '2']);
  assert.deepEqual(sel('sign(pu) / 2'), ['0', '0.5']);
});

test('type inconnu : MOD, ROUND et TRUNCATE sont refusés ; CEIL, FLOOR, SIGN, POWER, SQRT n\'en dépendent pas', () => {
  assert.throws(() => sel('mod(x, 2)'), /pas encore supporté/);
  assert.throws(() => sel('round(x, 1)'), /pas encore supporté/);
  assert.throws(() => sel('truncate(x, 1)'), /pas encore supporté/);
  assert.deepEqual(sel('floor(x)'), ['0', '7']);
  assert.deepEqual(sel('sign(x)'), ['0', '1']);
});
