const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { findContextFolder } = require('../out/context-folder');

function tree() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rpgle-find-'));
  fs.mkdirSync(path.join(root, 'context'));
  fs.mkdirSync(path.join(root, 'fichiers_test', 'sous'), { recursive: true });
  return root;
}

test('le context/ est cherché en remontant depuis le dossier du fichier', () => {
  const root = tree();
  const found = findContextFolder(path.join(root, 'fichiers_test', 'sous', 'pgm.rpgle'));
  assert.equal(found, path.join(root, 'context'));
});

test('le context/ le plus proche du fichier l\'emporte', () => {
  const root = tree();
  fs.mkdirSync(path.join(root, 'fichiers_test', 'context'));
  const found = findContextFolder(path.join(root, 'fichiers_test', 'pgm.rpgle'));
  assert.equal(found, path.join(root, 'fichiers_test', 'context'));
});

test('sans context/ trouvé : repli sur le dossier de travail donné', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rpgle-none-'));
  const found = findContextFolder(path.join(root, 'pgm.rpgle'), path.join(root, 'ws'));
  assert.equal(found, path.join(root, 'ws', 'context'));
});
