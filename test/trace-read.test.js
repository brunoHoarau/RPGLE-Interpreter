const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { readTrace } = require(path.join(__dirname, '..', 'out', 'testing', 'trace-read'));

function fichier(contenu) {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'rpgle-trace-')), 't.jsonl');
  fs.writeFileSync(f, contenu);
  return f;
}

test('readTrace : fichier absent donne []', () => {
  assert.deepStrictEqual(readTrace(path.join(os.tmpdir(), 'rpgle-absent-xyz.jsonl')), []);
});

test('readTrace : une entrée par ligne, lignes vides ignorées', () => {
  const f = fichier('{"program":"a.rpgle","screens":[]}\n\n{"program":"b.rpgle","screens":[{"file":"F"}]}\n');
  assert.deepStrictEqual(readTrace(f), [
    { program: 'a.rpgle', screens: [] },
    { program: 'b.rpgle', screens: [{ file: 'F' }] },
  ]);
});

test('readTrace : ligne invalide, erreur nommant la ligne', () => {
  const f = fichier('{"program":"a","screens":[]}\n\npas du json\n');
  assert.throws(() => readTrace(f), /ligne 3/);
});

test('readTrace : ligne sans program/screens, erreur nommant la ligne', () => {
  const f = fichier('{"program":"a"}\n');
  assert.throws(() => readTrace(f), /ligne 1.*program.*screens/);
});
