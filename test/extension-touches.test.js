// Touches de fonction du panneau 5250 : VS Code transmet aussi les touches de la page à ses propres raccourcis (F1 palette,
// F5 débogage...). Tant que le panneau a le focus, l'extension les neutralise par un raccourci vers une commande sans effet.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const host = fs.readFileSync(path.join(root, 'src', 'interactive', 'panel-host.ts'), 'utf8');
const extension = fs.readFileSync(path.join(root, 'src', 'extension.ts'), 'utf8');

test('le panneau a un identifiant de vue, repris par les raccourcis', () => {
  const viewType = /createWebviewPanel\('([^']+)'/.exec(host)[1];
  assert.equal(viewType, 'rpgle.screen');
});

test('F1 à F12 et Maj+F1 à Maj+F12 sont neutralisés tant que le panneau a le focus', () => {
  const bindings = pkg.contributes.keybindings.filter(k => k.command === 'rpgle.panelKey');
  const when = "activeWebviewPanelId == 'rpgle.screen'";
  for (let n = 1; n <= 12; n++) {
    for (const key of [`f${n}`, `shift+f${n}`]) {
      assert.ok(bindings.some(b => b.key === key && b.when === when), key);
    }
  }
  assert.equal(bindings.length, 24);
});

test('la commande sans effet est enregistrée par l\'extension', () => {
  assert.match(extension, /registerCommand\('rpgle\.panelKey'/);
});
