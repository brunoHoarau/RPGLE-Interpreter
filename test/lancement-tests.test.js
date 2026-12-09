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

test('findTestFile : source hors QRPGLE, JSTEST frère du dossier du source', () => {
  const racine = projet('AUTRE', true);
  assert.strictEqual(findTestFile(path.join(racine, 'AUTRE', 'x.rpgle')), path.join(racine, 'JSTEST', 'x.test.js'));
});

test('findTestFile : source hors QRPGLE, JSTEST dans le dossier du source', () => {
  const racine = projet('AUTRE', false);
  fs.mkdirSync(path.join(racine, 'AUTRE', 'JSTEST'));
  fs.writeFileSync(path.join(racine, 'AUTRE', 'JSTEST', 'x.test.js'), '');
  assert.strictEqual(findTestFile(path.join(racine, 'AUTRE', 'x.rpgle')), path.join(racine, 'AUTRE', 'JSTEST', 'x.test.js'));
});

test('findTestFile : source hors QRPGLE, test à côté du source', () => {
  const racine = projet('AUTRE', false);
  fs.writeFileSync(path.join(racine, 'AUTRE', 'x.test.js'), '');
  assert.strictEqual(findTestFile(path.join(racine, 'AUTRE', 'x.rpgle')), path.join(racine, 'AUTRE', 'x.test.js'));
});

test('findTestFile : le message cite les emplacements cherchés', () => {
  const racine = projet('AUTRE', false);
  assert.throws(() => findTestFile(path.join(racine, 'AUTRE', 'x.rpgle')), /x\.test\.js[\s\S]*x\.test\.js/);
});

test('buildTestCommand : test à côté du source, lancé depuis son dossier', () => {
  const racine = projet('AUTRE', false);
  avecVitest(racine, { vitest: './vitest.mjs' });
  const testFile = path.join(racine, 'AUTRE', 'x.test.js');
  fs.writeFileSync(testFile, '');
  assert.strictEqual(buildTestCommand(testFile, {}).cwd, path.join(racine, 'AUTRE'));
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

test('buildTestCommand : lettre de lecteur en minuscule (VS Code) ramenée à la casse réelle', { skip: process.platform !== 'win32' }, () => {
  const racine = fs.realpathSync.native(projet('QRPGLE', true));
  const vitestBin = avecVitest(racine, './vitest.mjs');
  const testFile = path.join(racine, 'JSTEST', 'x.test.js');
  const minuscule = testFile[0].toLowerCase() + testFile.slice(1);
  const c = buildTestCommand(minuscule, {});
  assert.deepStrictEqual(c.args, [vitestBin, 'run', testFile]);
  assert.strictEqual(c.cwd, racine);
});

test('buildTestCommand : sortie sans codes couleur (le canal VS Code ne les interprète pas)', () => {
  const racine = projet('QRPGLE', true);
  avecVitest(racine, './vitest.mjs');
  const c = buildTestCommand(path.join(racine, 'JSTEST', 'x.test.js'), { FORCE_COLOR: '1', A: '1' });
  assert.strictEqual(c.env.NO_COLOR, '1');
  assert.strictEqual(c.env.FORCE_COLOR, undefined);
  assert.strictEqual(c.env.A, '1');
});
