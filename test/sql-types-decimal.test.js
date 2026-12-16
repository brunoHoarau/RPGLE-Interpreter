// SQL : types décimal et flottant des expressions, division (réf. Db2 for i SQL : opérateurs arithmétiques, formules décimales)
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { run } = require('./helpers');
const { parseExpression } = require(path.join(__dirname, '..', 'out', 'sql-engine', 'expression'));
const { evaluateExpression } = require(path.join(__dirname, '..', 'out', 'sql-engine', 'evaluate'));

const ev = text => evaluateExpression(parseExpression(text, new Set()), {}, { get: () => undefined, set() {} });
const sqlCode = text => { try { ev(text); } catch (e) { return e.sqlCode; } return undefined; };

test('division décimale : quotient exact tronqué à l\'échelle du résultat', () => {
  assert.equal(ev('7.0 / 2'), 3.5);
  assert.equal(ev('7 / 2.0'), 3.5);
  assert.equal(ev('1.0 / 4'), 0.25);
  assert.equal(ev('10.5 / 0.5'), 21);
  assert.equal(ev('-7.5 / 2'), -3.75);
  assert.equal(ev('1000. / 8'), 125);
});

test('division décimale dont le quotient dépasse 15 chiffres significatifs : refusée', () => {
  assert.throws(() => ev('10.0 / 3'), /pas encore supporté/);
  assert.throws(() => ev('1 / 3.0'), /pas encore supporté/);
});

test('division décimale par zéro : SQLCOD -801', () => {
  assert.equal(sqlCode('1.0 / 0'), -801);
  assert.equal(sqlCode('1 / 0.0'), -801);
});

test('les opérations + - * entre décimaux restent exactes et se composent avec la division', () => {
  assert.equal(ev('(1.5 + 2.5) / 8'), 0.5);
  assert.equal(ev('(0.1 + 0.2) / 2'), 0.15);
  assert.equal(ev('1.5 * 2 / 4'), 0.75);
});

const ART = { programs: {}, tables: { ART: { columns: [
  { name: 'QTE', type: 'INTEGER' }, { name: 'PU', type: 'DECIMAL(7,2)' }, { name: 'ZN', type: 'NUMERIC(5,1)' }, { name: 'X' },
], data: [{ QTE: 7, PU: 10.5, ZN: 3.5, X: 7 }] } } };
const sel = (expr, head = '') => {
  const [code, value] = run(`${head}dcl-s r packed(15:6);\nexec sql select ${expr} into :r from art;\ndsply %char(sqlcod);\ndsply %char(r);`, ART);
  return [code, String(Number(value))];
};

test('colonne DECIMAL / entier ; entier / colonne DECIMAL', () => {
  assert.deepEqual(sel('pu / 2'), ['0', '5.25']);
  assert.deepEqual(sel('pu / 4'), ['0', '2.625']);
  assert.deepEqual(sel('qte * 3 / pu'), ['0', '2']);
});

test('colonne NUMERIC (zoned) et décimal composé', () => {
  assert.deepEqual(sel('zn / 2'), ['0', '1.75']);
  assert.deepEqual(sel('(pu + 1) / 2'), ['0', '5.75']);
  assert.deepEqual(sel('pu / zn'), ['0', '3']);
});

test('variable hôte packed et zoned', () => {
  const head = `dcl-s p packed(5:2) inz(7.50);\ndcl-s z zoned(3:1) inz(1.5);\n`;
  assert.deepEqual(sel(':p / 2', head), ['0', '3.75']);
  assert.deepEqual(sel(':p / :z', head), ['0', '5']);
});

test('variable hôte flottante : division en double précision', () => {
  const head = `dcl-s f float(8) inz(7);\n`;
  assert.deepEqual(sel(':f / 2', head), ['0', '3.5']);
  assert.deepEqual(sel(':f / 4 * 2', head), ['0', '3.5']);
});

test('quotient non terminant sur colonne décimale : refusé ; type inconnu : toujours refusé', () => {
  assert.throws(() => sel('pu / 9'), /pas encore supporté/);
  assert.throws(() => sel('x / 2.0'), /pas encore supporté/);
});
