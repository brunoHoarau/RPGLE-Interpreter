const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { findTestFile, buildTestCommand } = require(path.join(__dirname, '..', 'out', 'testing', 'locate'));

function projet(dossierSource, avecTest) {
  const racine = fs.mkdtempSync(path.join(os.tmpdir(), 'rpgle-lancement-'));
  fs.mkdirSync(path.join(racine, dossierSource), { recursive: true });
  fs.mkdirSync(path.join(racine, 'JSTEST'), { recursive: true });
  fs.writeFileSync(path.join(racine, dossierSource, 'x.rpgle'), '');
  if (avecTest) fs.writeFileSync(path.join(racine, 'JSTEST', 'x.test.js'), '');
  return racine;
}

test('findTestFile : QRPGLE/x.rpgle donne JSTEST/x.test.js', () => {
  const racine = projet('QRPGLE', true);
  assert.strictEqual(findTestFile(path.join(racine, 'QRPGLE', 'x.rpgle')), path.join(racine, 'JSTEST', 'x.test.js'));
});

test('findTestFile : la casse du dossier qrpgle est acceptée', () => {
  const racine = projet('qrpgle', true);
  assert.strictEqual(findTestFile(path.join(racine, 'qrpgle', 'x.rpgle')), path.join(racine, 'JSTEST', 'x.test.js'));
});

test('findTestFile : source hors du dossier QRPGLE refusée', () => {
  const racine = projet('AUTRE', true);
  assert.throws(() => findTestFile(path.join(racine, 'AUTRE', 'x.rpgle')), /dossier QRPGLE/);
});

test('findTestFile : test absent, le message nomme le fichier attendu', () => {
  const racine = projet('QRPGLE', false);
  assert.throws(() => findTestFile(path.join(racine, 'QRPGLE', 'x.rpgle')), /x\.test\.js/);
});

test('buildTestCommand : npx vitest run depuis la racine du projet', () => {
  const racine = projet('QRPGLE', true);
  const testFile = path.join(racine, 'JSTEST', 'x.test.js');
  const c = buildTestCommand(testFile, { A: '1' }, 'linux');
  assert.strictEqual(c.cmd, 'npx');
  assert.deepStrictEqual(c.args, ['vitest', 'run', testFile]);
  assert.strictEqual(c.cwd, racine);
  assert.strictEqual(c.env.A, '1');
});

test('buildTestCommand : npx.cmd sous Windows', () => {
  const c = buildTestCommand(path.join('r', 'JSTEST', 'x.test.js'), {}, 'win32');
  assert.strictEqual(c.cmd, 'npx.cmd');
});
