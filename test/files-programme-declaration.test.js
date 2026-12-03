// Fichiers décrits par programme : analyse de DISK(n), KEYED(*CHAR:k), KEYLOC(p)
const test = require('node:test');
const assert = require('node:assert/strict');
const { parse } = require('./helpers');

const decl = src => parse(src).files[0];

test('DISK(n) KEYED(*CHAR:k) KEYLOC(p) : nœud de déclaration', () => {
  const node = decl('dcl-f f disk(40) usage(*update:*output) keyed(*char:6) keyloc(1);');
  assert.equal(node.recordLength, 40);
  assert.equal(node.keyLength, 6);
  assert.equal(node.keyLoc, 1);
  assert.equal(node.keyed, true);
  assert.deepEqual(node.usage, { input: true, output: true, update: true, delete: false });
});

test('DISK(n) sans clé, avec constante nommée ; DISK(*EXT) inchangé', () => {
  const node = decl('dcl-c LG 40;\ndcl-f f disk(LG);');
  assert.equal(node.recordLength, 40);
  assert.equal(node.keyed, false);
  assert.equal(decl('dcl-f f disk(*ext);').recordLength, undefined);
});

test('DISK(n) : valeurs et formes refusées', () => {
  assert.throws(() => parse('dcl-f f disk(0);'), /DISK\(0\).*1 et 32766/);
  assert.throws(() => parse('dcl-f f disk(32767);'), /DISK\(32767\).*1 et 32766/);
  assert.throws(() => parse('dcl-f f disk(x);'), /DISK\(X\).*pas encore support/i);
  assert.throws(() => parse('dcl-f e workstn disk(40);'), /DISK et WORKSTN incompatibles/);
});

test('KEYED(*CHAR:k) et KEYLOC : cohérence entre eux et avec DISK(n)', () => {
  assert.throws(() => parse('dcl-f f keyed keyloc(3);'), /KEYLOC de DCL-F : il ne vaut que pour un fichier décrit par programme/);
  assert.throws(() => parse('dcl-f f keyed(*char:6);'), /KEYED\(\*CHAR:6\) de DCL-F : il ne vaut que pour un fichier décrit par programme/);
  assert.throws(() => parse('dcl-f f disk(40) keyed(*char:6);'), /KEYLOC/);
  assert.throws(() => parse('dcl-f f disk(40) keyloc(1);'), /KEYED\(\*CHAR:longueur\)/);
  assert.throws(() => parse('dcl-f f disk(40) keyed;'), /longueur de clé/);
  assert.throws(() => parse('dcl-f f disk(40) keyed(*char:6) keyloc(0);'), /KEYLOC\(0\).*1 et 32766/);
  assert.throws(() => parse('dcl-f f disk(40) keyed(*char:6) keyloc(36);'), /dépasse l'enregistrement/);
  assert.throws(() => parse('dcl-f f disk(40) keyed(*packed:6) keyloc(1);'), /pas encore support/i);
});

test('DISK(n) combiné à un autre mode de description : refusé', () => {
  for (const kw of ["extfile('X')", "extdesc('X')", 'rename(a:b)', 'prefix(p_)', "extmbr('M')", 'qualified', 'template']) {
    assert.throws(() => parse(`dcl-f f disk(40) ${kw};`), /disk\(n\)|décrit par programme/i, kw);
  }
});
