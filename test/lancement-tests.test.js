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

function avecVitest(racine, bin) {
  const dir = path.join(racine, 'node_modules', 'vitest');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'vitest', bin }));
  fs.writeFileSync(path.join(dir, 'vitest.mjs'), '');
  return path.join(dir, 'vitest.mjs');
}

test('buildTestCommand : node + binaire vitest du projet, depuis la racine', () => {
  const racine = projet('QRPGLE', true);
  const vitestBin = avecVitest(racine, { vitest: './vitest.mjs' });
  const testFile = path.join(racine, 'JSTEST', 'x.test.js');
  const c = buildTestCommand(testFile, { A: '1' });
  assert.strictEqual(c.cmd, process.execPath);
  assert.deepStrictEqual(c.args, [vitestBin, 'run', testFile]);
  assert.strictEqual(c.cwd, racine);
  assert.strictEqual(c.env.A, '1');
});

test('buildTestCommand : bin déclaré comme chaîne', () => {
  const racine = projet('QRPGLE', true);
  const vitestBin = avecVitest(racine, './vitest.mjs');
  const c = buildTestCommand(path.join(racine, 'JSTEST', 'x.test.js'), {});
  assert.strictEqual(c.args[0], vitestBin);
});

test('buildTestCommand : vitest absent du projet, message d installation', () => {
  const racine = projet('QRPGLE', true);
  assert.throws(
    () => buildTestCommand(path.join(racine, 'JSTEST', 'x.test.js'), {}),
    /vitest n'est pas installé dans le projet : lancez npm install vitest \(et installez rpgle-test en lien local : voir packages\/rpgle-test\/README\.md\)/,
  );
});
