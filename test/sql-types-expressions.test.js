// SQL : types des expressions arithmétiques (réf. Db2 for i SQL : opérateurs arithmétiques, constantes entières)
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { run } = require('./helpers');
const { parseExpression } = require(path.join(__dirname, '..', 'out', 'sql-engine', 'expression'));
const { evaluateExpression } = require(path.join(__dirname, '..', 'out', 'sql-engine', 'evaluate'));

const ev = text => evaluateExpression(parseExpression(text, new Set()), {}, { get: () => undefined, set() {} });
const sqlCode = text => { try { ev(text); } catch (e) { return e.sqlCode; } return undefined; };

test('deux entiers : division entière, le reste est perdu', () => {
  assert.equal(ev('7 / 2'), 3);
  assert.equal(ev('-7 / 2'), -3);
  assert.equal(ev('7 / 2 * 2'), 6);
  assert.equal(ev('1 / 3'), 0);
});

test('division par zéro entière : SQLCOD -801', () => {
  assert.equal(sqlCode('1 / 0'), -801);
});

test('division dont un opérande est décimal : refusée (pas encore supportée)', () => {
  assert.throws(() => ev('7.0 / 2'), /pas encore supporté/);
  assert.throws(() => ev('7 / 2.0'), /pas encore supporté/);
});

test('une constante entière est INTEGER : dépassement -802, sinon BIGINT', () => {
  assert.equal(sqlCode('2147483647 + 1'), -802);
  assert.equal(sqlCode('2147483647 * 2'), -802);
  assert.equal(sqlCode('-2147483647 - 2'), -802);
  assert.equal(ev('2147483648 + 1'), 2147483649);
  assert.equal(ev('2147483647 - 1'), 2147483646);
});

test('une constante décimale ne dépasse pas la plage INTEGER', () => {
  assert.equal(ev('2147483647.0 + 1'), 2147483648);
});

const ART = { programs: {}, tables: { ART: { columns: [
  { name: 'QTE', type: 'INTEGER' }, { name: 'PETIT', type: 'SMALLINT' }, { name: 'GROS', type: 'BIGINT' },
  { name: 'PU', type: 'DECIMAL(7,2)' }, { name: 'X' },
], data: [{ QTE: 7, PETIT: 200, GROS: 3000000000, PU: 10.5, X: 7 }] } } };
const sel = (expr, head = '') => run(`${head}dcl-s r int(20);\nexec sql select ${expr} into :r from art;\ndsply %char(sqlcod);\ndsply %char(r);`, ART);

test('colonne INTEGER / entier : division entière', () => {
  assert.deepEqual(sel('qte / 2'), ['0', '3']);
});

test('colonne SMALLINT * SMALLINT : résultat INTEGER, pas de dépassement à 16 bits', () => {
  assert.deepEqual(sel('petit * petit'), ['0', '40000']);
});

test('colonne INTEGER + constante : dépassement de INTEGER, SQLCOD -802', () => {
  assert.equal(sel('qte + 2147483647')[0], '-802');
});

test('colonne BIGINT : pas de dépassement à 32 bits', () => {
  assert.deepEqual(sel('gros + 1'), ['0', '3000000001']);
});

test('variable hôte int(10) et int(20)', () => {
  const head = `dcl-s n int(10) inz(2147483647);\ndcl-s b int(20) inz(2147483647);\n`;
  assert.equal(sel(':n + 1', head)[0], '-802');
  assert.deepEqual(sel(':b + 1', head), ['0', '2147483648']);
  assert.deepEqual(sel(':n / 2', head), ['0', '1073741823']);
});

test('type inconnu (colonne sans type) : la division reste refusée', () => {
  assert.throws(() => sel('x / 2'), /pas encore supporté/);
});

test('colonne décimale : la division reste refusée', () => {
  assert.throws(() => sel('pu / 2'), /pas encore supporté/);
});
