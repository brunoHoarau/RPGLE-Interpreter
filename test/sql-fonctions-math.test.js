// SQL : fonctions mathématiques scalaires (réf. Db2 for i SQL : LN, EXP, LOG10, ANTILOG, PI, SIN, COS, TAN, COT, ASIN, ACOS, ATAN,
// ATAN2, SINH, COSH, TANH, ATANH, DEGREES, RADIANS, RANDOM/RAND, GREATEST/LEAST)
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { run } = require('./helpers');
const { parseExpression } = require(path.join(__dirname, '..', 'out', 'sql-engine', 'expression'));
const { evaluateExpression } = require(path.join(__dirname, '..', 'out', 'sql-engine', 'evaluate'));

const ev = text => evaluateExpression(parseExpression(text, new Set()), {}, { get: () => undefined, set() {} });
const sqlCode = text => { try { ev(text); } catch (e) { return e.sqlCode; } return undefined; };
const refuse = text => assert.throws(() => ev(text), /pas encore supporté/, text);
const near = (text, expected) => assert.ok(Math.abs(ev(text) - expected) < 1e-12, `${text} = ${ev(text)}`);

test('LN, EXP, LOG10 et ANTILOG (double)', () => {
  near('ln(1)', 0);
  near('ln(31.62)', Math.log(31.62));
  near('exp(0)', 1);
  near('exp(1)', Math.E);
  near('log10(100)', 2);
  near('antilog(2)', 100);
  near('antilog(1.5)', Math.pow(10, 1.5));
});

test('LN et LOG10 exigent un argument supérieur à zéro : zéro et négatif refusés', () => {
  refuse('ln(0)');
  refuse('ln(-1)');
  refuse('log10(0)');
  refuse('log10(-5)');
});

test('EXP et ANTILOG hors de la plage des flottants : refusés', () => {
  refuse('exp(1000)');
  refuse('antilog(1000)');
});

test('PI et fonctions trigonométriques directes', () => {
  near('pi()', Math.PI);
  near('sin(0)', 0);
  near('cos(0)', 1);
  near('tan(0)', 0);
  near('sin(pi() / 2)', 1);
  near('cos(pi())', -1);
  near('cot(1)', 1 / Math.tan(1));
  near('cos(1.5)', Math.cos(1.5));
});

test('COT(0) : refusé', () => {
  refuse('cot(0)');
});

test('fonctions trigonométriques inverses : ASIN, ACOS, ATAN, ATAN2', () => {
  near('asin(1)', Math.PI / 2);
  near('acos(1)', 0);
  near('acos(-1)', Math.PI);
  near('atan(1)', Math.PI / 4);
  near('atan2(1, 2)', 1.1071487177940904);
  near('atan2(-1, -1)', -3 * Math.PI / 4);
});

test('ASIN et ACOS hors de [-1, 1], ATANH hors de ]-1, 1[ : refusés', () => {
  refuse('asin(2)');
  refuse('acos(-1.5)');
  refuse('atanh(1)');
  refuse('atanh(-1)');
});

test('fonctions hyperboliques : SINH, COSH, TANH, ATANH', () => {
  near('sinh(1)', Math.sinh(1));
  near('cosh(1)', Math.cosh(1));
  near('cosh(0)', 1);
  near('tanh(0.5)', Math.tanh(0.5));
  near('atanh(0.5)', Math.atanh(0.5));
});

test('DEGREES et RADIANS', () => {
  near('degrees(pi())', 180);
  near('degrees(1)', 180 / Math.PI);
  near('radians(180)', Math.PI);
  near('radians(90)', Math.PI / 2);
});

test('argument nul : résultat nul', () => {
  for (const f of ['ln', 'exp', 'log10', 'antilog', 'sin', 'cos', 'tan', 'cot', 'asin', 'acos', 'atan', 'sinh', 'cosh', 'tanh', 'atanh', 'degrees', 'radians']) {
    assert.equal(ev(`${f}(null)`), null, f);
  }
  assert.equal(ev('atan2(null, 1)'), null);
  assert.equal(ev('atan2(1, null)'), null);
});

test('chaîne en argument (conversion en flottant non simulée) : refusée', () => {
  refuse("ln('2')");
  refuse("sin('0')");
  refuse("atan2('1', 1)");
  refuse("degrees('180')");
});

test('nombre d\'arguments incorrect : SQLCOD -170', () => {
  assert.equal(sqlCode('ln(1, 2)'), -170);
  assert.equal(sqlCode('sin()'), -170);
  assert.equal(sqlCode('atan2(1)'), -170);
  assert.equal(sqlCode('pi(1)'), -170);
});

test('RAND et RANDOM sans graine : flottant entre 0 et 1 ; avec graine : refusé', () => {
  for (const f of ['rand()', 'random()']) {
    for (let i = 0; i < 20; i++) {
      const v = ev(f);
      assert.ok(typeof v === 'number' && v >= 0 && v <= 1, f);
    }
  }
  refuse('rand(100)');
  refuse('random(7)');
});

test('GREATEST et LEAST : plus grand ou plus petit argument', () => {
  assert.equal(ev('greatest(1, 5, 3)'), 5);
  assert.equal(ev('least(4, 2, 9)'), 2);
  assert.equal(ev('greatest(5.5, 4.5, 6.25)'), 6.25);
  assert.equal(ev('least(5.5, 4.5, 6.25)'), 4.5);
  assert.equal(ev("greatest('AA', 'AB', 'A')"), 'AB');
  assert.equal(ev("least('b', 'a')"), 'a');
});

test('GREATEST et LEAST : un argument nul donne null', () => {
  assert.equal(ev('greatest(1, null, 3)'), null);
  assert.equal(ev('least(null, 2)'), null);
});

test('GREATEST et LEAST : au moins deux arguments (SQLCOD -170)', () => {
  assert.equal(sqlCode('greatest(1)'), -170);
  assert.equal(sqlCode('least(1)'), -170);
});

test('GREATEST de types incompatibles (nombre et texte) : refusé', () => {
  refuse("greatest(1, 'a')");
});

const T = { programs: {}, tables: { T: { columns: [{ name: 'A', type: 'INTEGER' }, { name: 'B', type: 'DECIMAL(7,2)' }], data: [{ A: 3, B: 10.5 }] } } };
const sel = expr => run(`dcl-s r packed(15:6);\nexec sql select ${expr} into :r from t;\ndsply %char(sqlcod);\ndsply %char(r);`, T).map(String);

test('dans une requête : fonctions sur colonnes et dans un calcul', () => {
  assert.deepEqual(sel('greatest(a, b)'), ['0', '10.500000']);
  assert.deepEqual(sel('least(a, b) + 1'), ['0', '4.000000']);
  assert.deepEqual(sel('floor(exp(a))'), ['0', '20.000000']);
});
