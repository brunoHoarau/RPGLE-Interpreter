// Ecrans : terminal scripté, étapes non consommées
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { ScriptedTerminal } = require(path.join(__dirname, '..', 'out', 'screens', 'scripted-terminal'));

const screen = { file: 'ECRAN', format: 'FMT01' };

test('remaining : étapes non consommées du scénario', () => {
  const terminal = new ScriptedTerminal([{ format: 'FMT01' }]);
  assert.equal(terminal.remaining, 1);
  terminal.input(screen);
  assert.equal(terminal.remaining, 0);
});

test('remaining : un scénario vide n\'a rien de restant', () => {
  assert.equal(new ScriptedTerminal([]).remaining, 0);
});
