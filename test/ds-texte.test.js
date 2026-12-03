// DS texte : une DS dont toutes les sous-zones sont CHAR est un tampon d'octets, ses sous-zones des vues
const test = require('node:test');
const assert = require('node:assert/strict');
const { Runtime } = require('../out/runtime');
const { textDsOf } = require('../out/ds-text');

const CHAR = length => ({ type: 'DataType', typeName: 'char', length });
const field = (name, length, value = '', start) => ({ name, type: CHAR(length), value: value.padEnd(length, ' '), ...(start ? { start } : {}) });

function declare(fields, qualified = true, link = {}, name = 'a') {
  const runtime = new Runtime();
  runtime.declareDataStructure(name, fields, qualified, link);
  return runtime;
}

test('DS texte : écrire une sous-zone modifie ses octets et seulement ceux-là', () => {
  const rt = declare([field('x', 4), field('y', 3)]);
  const ds = textDsOf(rt.getVariable('a'));
  assert.equal(ds.length, 7);
  assert.equal(ds.text(), '       ');
  rt.setField('a', 'x', 'AB');
  rt.setField('a', 'y', 'XYZ');
  assert.equal(ds.text(), 'AB  XYZ');
  rt.setField('a', 'x', 'Q');
  assert.equal(ds.text(), 'Q   XYZ');
  assert.equal(rt.getField('a', 'y'), 'XYZ');
});

test('DS texte : setText complète de blancs à droite ou tronque, les sous-zones suivent', () => {
  const rt = declare([field('x', 4), field('y', 3)]);
  const ds = textDsOf(rt.getVariable('a'));
  ds.setText('ABCDEFGHIJ');
  assert.deepEqual([rt.getField('a', 'x'), rt.getField('a', 'y')], ['ABCD', 'EFG']);
  ds.setText('AB');
  assert.deepEqual([rt.getField('a', 'x'), rt.getField('a', 'y')], ['AB  ', '   ']);
  assert.equal(ds.text(), 'AB     ');
});

test('DS texte : valeurs de déclaration (INZ) à leur position, trous et LEN en blancs', () => {
  const rt = declare([field('code', 3, 'ABC', 1), field('suffix', 3, 'XYZ', 6)], true, { length: 10 });
  const ds = textDsOf(rt.getVariable('a'));
  assert.equal(ds.length, 10);
  assert.equal(ds.text(), 'ABC  XYZ  ');
});

test('DS texte non qualifiée : les sous-zones sont des variables sur le même tampon', () => {
  const rt = declare([field('part1', 2), field('part2', 3)], false);
  rt.setVariable('part2', 'ZZZ');
  assert.equal(textDsOf(rt.getVariable('a')).text(), '  ZZZ');
});

test('DS texte : la copie par propagation donne les valeurs courantes, sans lien avec le tampon', () => {
  const rt = declare([field('x', 2, 'AB'), field('y', 2, 'CD')]);
  const copy = { ...rt.getVariable('a') };
  assert.deepEqual(copy, { x: 'AB', y: 'CD' });
  rt.setField('a', 'x', 'ZZ');
  assert.deepEqual(copy, { x: 'AB', y: 'CD' });
  assert.deepEqual(Object.keys(rt.getVariable('a')), ['x', 'y']);
  assert.deepEqual(rt.getVariable('a'), { x: 'ZZ', y: 'CD' });
});

test('DS non texte (sous-zone numérique, DIM) : objet simple inchangé', () => {
  const mixed = declare([field('x', 2), { name: 'n', type: { type: 'DataType', typeName: 'packed', length: 5, decimals: 0 }, value: 0 }]);
  assert.equal(textDsOf(mixed.getVariable('a')), undefined);
  const tableau = new Runtime();
  tableau.declareDataStructure('d', [field('x', 2)], true, {}, { max: 3, auto: false });
  assert.equal(tableau.isDsArray('d'), true);   // les éléments d'une DS tableau restent des objets simples
});
