// Opcode TEST : validité d'une date, d'une heure ou d'un timestamp (formats *ISO et *ISO0)
const test = require('node:test');
const assert = require('node:assert/strict');
const { run, parse } = require('./helpers');
const NOT_SUPPORTED = /pas encore support/i;

const check = (decl, op) => run(`
${decl}
${op}
dsply %error;
dsply %status;
`);

test('TEST(DE) : date caractère *ISO valide ou non', () => {
  assert.deepEqual(check(`dcl-s d char(10) inz('2024-02-29');`, 'test(de) *iso d;'), ['false', '0']);
  assert.deepEqual(check(`dcl-s d char(10) inz('2023-02-29');`, 'test(de) *iso d;'), ['true', '112']);
  assert.deepEqual(check(`dcl-s d char(10) inz('2024/02/29');`, 'test(de) d;'), ['true', '112']);
});

test('TEST(TE) et TEST(ZE) : heure et timestamp', () => {
  assert.deepEqual(check(`dcl-s t char(8) inz('12.30.45');`, 'test(te) t;'), ['false', '0']);
  assert.deepEqual(check(`dcl-s t char(8) inz('24.00.00');`, 'test(te) *iso t;'), ['false', '0']);
  assert.deepEqual(check(`dcl-s t char(8) inz('25.00.00');`, 'test(te) t;'), ['true', '112']);
  assert.deepEqual(check(`dcl-s z char(26) inz('2024-02-29-12.30.45.123456');`, 'test(ze) z;'), ['false', '0']);
  assert.deepEqual(check(`dcl-s z char(26) inz('2024-02-30-12.30.45.123456');`, 'test(ze) z;'), ['true', '112']);
});

test('TEST : zone numérique, chiffres de droite seulement', () => {
  assert.deepEqual(check(`dcl-s n packed(8:0) inz(20240229);`, 'test(de) n;'), ['false', '0']);
  assert.deepEqual(check(`dcl-s n packed(8:0) inz(20230229);`, 'test(de) n;'), ['true', '112']);
  assert.deepEqual(check(`dcl-s n packed(10:0) inz(1020240229);`, 'test(de) n;'), ['false', '0']);
  assert.deepEqual(check(`dcl-s n zoned(6:0) inz(123000);`, 'test(te) n;'), ['false', '0']);
});

test('TEST : *ISO0 (sans séparateurs) et zone caractère plus longue que le format', () => {
  assert.deepEqual(check(`dcl-s d char(8) inz('20240229');`, 'test(de) *iso0 d;'), ['false', '0']);
  assert.deepEqual(check(`dcl-s d char(8) inz('20230229');`, 'test(de) *iso0 d;'), ['true', '112']);
  assert.deepEqual(check(`dcl-s d char(12) inz('2024-02-29xx');`, 'test(de) d;'), ['false', '0']);
  assert.deepEqual(check(`dcl-s d char(8) inz('2024-02-');`, 'test(de) d;'), ['true', '112']);
});

test('TEST(ZE) *ISO0 et TEST(TE) *ISO0', () => {
  assert.deepEqual(check(`dcl-s z char(20) inz('20240229123045123456');`, 'test(ze) *iso0 z;'), ['false', '0']);
  assert.deepEqual(check(`dcl-s z char(20) inz('20240230123045123456');`, 'test(ze) *iso0 z;'), ['true', '112']);
  assert.deepEqual(check(`dcl-s t char(6) inz('123045');`, 'test(te) *iso0 t;'), ['false', '0']);
});

test('TEST(E) sur un champ date : toujours valide', () => {
  assert.deepEqual(check(`dcl-s dt date inz(d'2024-01-01');`, 'test(e) dt;'), ['false', '0']);
});

test('TEST : %ERROR remis à zéro par un TEST valide', () => {
  assert.deepEqual(run(`
dcl-s d char(10) inz('2023-02-29');
test(de) d;
dsply %error;
d = '2024-02-29';
test(de) d;
dsply %error;
`), ['true', 'false']);
});

test('TEST : refus et erreurs de compilation', () => {
  assert.throws(() => parse(`dcl-s d char(10); test d;`), /\(E\)/);
  assert.throws(() => parse(`dcl-s d char(10); test(d) d;`), /\(E\)/);
  assert.throws(() => parse(`dcl-s d char(10); test(e) d;`), /D, T ou Z/);
  assert.throws(() => parse(`dcl-s d char(10); test(dte) d;`), /D, T ou Z/);
  assert.throws(() => parse(`dcl-s dt date; test(de) dt;`), /date.*extenseur|extenseur.*date/i);
  assert.throws(() => parse(`dcl-s d char(10); test(de) *dmy d;`), NOT_SUPPORTED);
  assert.throws(() => parse(`dcl-s d char(10); test(ze) *usa d;`), NOT_SUPPORTED);
  assert.throws(() => parse(`dcl-s d char(10) dim(2); test(de) d(1);`), NOT_SUPPORTED);
});
