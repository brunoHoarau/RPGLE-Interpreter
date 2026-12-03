// Fichiers décrits par programme : zones clés virtuelles (un octet par zone) dans NativeFile, et déclaration
const test = require('node:test');
const assert = require('node:assert/strict');
const { NativeFile } = require('../out/files');
const { run } = require('./helpers');

const CHAR = n => ({ type: 'DataType', typeName: 'char', length: n });
const KEY_LOC = 1;
const K = 3;
function file(rows, extra = {}) {
  const zones = Array.from({ length: K }, (_, i) => `K${i + 1}`);
  const fields = [{ name: 'RECORD', type: CHAR(8) }, ...zones.map(name => ({ name, type: CHAR(1) }))];
  const virtualKeys = Object.fromEntries(zones.map((name, i) => [name, row => row.RECORD[KEY_LOC - 1 + i]]));
  return new NativeFile('F', 'F', fields, zones, rows, { virtualKeys, ...extra });
}

test('NativeFile : lecture dans l\'ordre de la clé virtuelle (octets, EBCDIC pour le texte)', () => {
  const f = file([{ RECORD: 'BBB-----' }, { RECORD: 'AAA-----' }, { RECORD: 'a  -----' }, { RECORD: '111-----' }]);
  const order = [];
  for (let r = f.read(); !r.eof; r = f.read()) order.push(r.record.RECORD.slice(0, 3));
  assert.deepEqual(order, ['a  ', 'AAA', 'BBB', '111']);   // EBCDIC : minuscules < majuscules < chiffres
});

test('NativeFile : clé binaire (octets non texte) comparée par code d\'octet', () => {
  const f = file([{ RECORD: '\x00\x02\x00-----' }, { RECORD: '\x00\x01\xFF-----' }, { RECORD: '\x00\x01\x02-----' }]);
  const order = [];
  for (let r = f.read(); !r.eof; r = f.read()) order.push(r.record.RECORD.charCodeAt(1) * 256 + r.record.RECORD.charCodeAt(2) * 0 + r.record.RECORD.charCodeAt(2));
  assert.deepEqual(order, [258, 511, 512]);
});

test('NativeFile : CHAIN sur clé partielle (préfixe d\'octets) et complète', () => {
  const f = file([{ RECORD: 'CLI001--' }, { RECORD: 'CLI002--' }, { RECORD: 'ZZZ001--' }]);
  assert.equal(f.chain(['C', 'L', 'I']).record.RECORD, 'CLI001--');
  assert.equal(f.chain(['Z', 'Z', 'Z']).record.RECORD, 'ZZZ001--');
  assert.equal(f.chain(['X']).found, false);
});

test('NativeFile : UPDATE recalcule la clé virtuelle ; WRITE d\'un doublon refusé si clé unique', () => {
  const rows = [{ RECORD: 'AAA-----' }, { RECORD: 'BBB-----' }];
  const f = file(rows, { updatable: true, uniqueKeys: ['K1', 'K2', 'K3'] });
  f.chain(['A', 'A', 'A']);
  assert.deepEqual(f.update({ RECORD: 'CCC-----' }), {});
  assert.equal(f.chain(['C', 'C', 'C']).found, true);
  assert.equal(f.chain(['A', 'A', 'A']).found, false);
  assert.deepEqual(f.write({ RECORD: 'BBB-----' }), { failure: 'duplicate' });
  assert.deepEqual(f.write({ RECORD: 'DDD-----' }), {});
  assert.equal(rows.length, 3);
});

const CTX = (extra = {}) => ({ programs: {}, tables: { F: { columns: [{ name: 'RECORD', type: 'char(8)' }], data: [{ RECORD: 'AB      ' }], recordLength: 8, ...extra } } });

test('DCL-F DISK(n) : table plate requise, longueur identique', () => {
  assert.doesNotThrow(() => run('dcl-f f disk(8);', CTX()));
  assert.throws(() => run('dcl-f f disk(8);', { programs: {}, tables: {} }), /F absent/);
  assert.throws(() => run('dcl-f f disk(8);', { programs: {}, tables: { F: { columns: [{ name: 'A', type: 'INT' }], data: [] } } }), /longueur d'enregistrement 8 déclarée, 4 calculée \(A 4\)/);
  assert.throws(() => run('dcl-f f disk(10);', CTX()), /longueur d'enregistrement 10.*8 dans tables\.json.*CPF4131/);
  assert.doesNotThrow(() => run('dcl-f f disk(8) keyed(*char:2) keyloc(1);', CTX()));
});
