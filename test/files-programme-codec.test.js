// Fichiers décrits par programme : codec octets <-> valeurs (un caractère = un octet)
const test = require('node:test');
const assert = require('node:assert/strict');
const { byteSize, encodeField, decodeField } = require('../out/files/record-codec');

const T = (typeName, length, decimals) => ({ type: 'DataType', typeName, length, decimals });
const CASES = [
  [T('packed', 5, 2), -123.45, '\x12\x34\x5D'],
  [T('packed', 4, 0), 42, '\x00\x04\x2F'],
  [T('zoned', 5, 2), -123.45, '1234N'],
  [T('zoned', 5, 2), 123.45, '12345'],
  [T('zoned', 3, 0), -100, '10}'],
  [T('int', 10), 258, '\x00\x00\x01\x02'],
  [T('int', 10), -1, '\xFF\xFF\xFF\xFF'],
  [T('int', 3), -2, '\xFE'],
  [T('uns', 5), 65535, '\xFF\xFF'],
  [T('char', 4), 'AB', 'AB  '],
];

test('codec : encodage et décodage (valeurs de la spec)', () => {
  for (const [type, value, bytes] of CASES) {
    assert.equal(encodeField(type, value), bytes, `${type.typeName} encode ${value}`);
    assert.equal(decodeField(type, bytes), value === 'AB' ? 'AB  ' : value, `${type.typeName} decode`);
  }
});

test('codec : tailles en octets', () => {
  assert.deepEqual([T('packed', 9, 2), T('zoned', 7, 0), T('int', 5), T('int', 20), T('uns', 10), T('char', 6)].map(byteSize), [5, 7, 2, 8, 4, 6]);
});

test('codec : packed accepte les signes C/F (positif) et D (négatif) à la lecture', () => {
  assert.equal(decodeField(T('packed', 5, 2), '\x12\x34\x5C'), 123.45);
  assert.equal(decodeField(T('packed', 5, 2), '\x12\x34\x5F'), 123.45);
  assert.equal(decodeField(T('packed', 5, 2), '\x12\x34\x5D'), -123.45);
});

test('codec : valeur trop grande, octets invalides, types non supportés refusés', () => {
  assert.throws(() => encodeField(T('packed', 3, 0), 12345), /ne tient pas/);
  assert.throws(() => encodeField(T('int', 3), 200), /ne tient pas/);
  assert.throws(() => decodeField(T('packed', 5, 2), '\xAB\x34\x5C'), /packed invalide/);
  assert.throws(() => decodeField(T('zoned', 3, 0), 'A12'), /zoned invalide/);
  for (const t of ['float', 'ind']) {
    assert.throws(() => byteSize(T(t, 10)), /non supporté dans un fichier décrit par programme/, t);
  }
});

test('codec : date, time, timestamp en texte ISO', () => {
  const { RpgDate } = require('../out/datetime');
  assert.deepEqual([T('date'), T('time'), T('timestamp')].map(byteSize), [10, 8, 26]);
  const d = decodeField(T('date'), '2026-12-03');
  assert.equal(d.kind, 'date');
  assert.equal(String(d), '2026-12-03');
  assert.equal(encodeField(T('date'), new RpgDate(2026, 1, 2)), '2026-01-02');
  assert.equal(String(decodeField(T('time'), '09.57.00')), '09.57.00');
  assert.equal(encodeField(T('time'), decodeField(T('time'), '09.57.00')), '09.57.00');
  assert.equal(String(decodeField(T('timestamp'), '2026-12-03-09.57.00.000000')), '2026-12-03-09.57.00.000000');
  assert.throws(() => decodeField(T('date'), '2026-13-40'), /date invalide/);
  assert.throws(() => decodeField(T('time'), '9:57:00 '), /time invalide/);
  assert.throws(() => encodeField(T('date'), 'texte'), /date invalide/);
});

test('codec : varchar(n) = préfixe de 2 octets grand-boutiste + n octets', () => {
  const V = n => ({ type: 'DataType', typeName: 'varchar', length: n });
  assert.equal(byteSize(V(6)), 8);
  assert.equal(encodeField(V(6), 'IBM'), '\x00\x03IBM   ');
  assert.equal(decodeField(V(6), '\x00\x03IBMxyz'), 'IBM');
  assert.equal(decodeField(V(6), '\x00\x00??????'), '');
  assert.equal(encodeField(V(6), ''), '\x00\x00      ');
  assert.throws(() => decodeField(V(6), '\x40\x40      '), error => error.status === 115 && /RNX0115/.test(error.message));
  assert.throws(() => encodeField(V(3), 'ABCD'), /ne tient pas/);
});

test('codec : varchar avec préfixe de 4 octets (VARCHAR(n : 4) ou n > 65535), délégué à num-codec', () => {
  const V = (n, decimals) => ({ type: 'DataType', typeName: 'varchar', length: n, decimals });
  assert.equal(byteSize(V(5, 4)), 9);
  assert.equal(byteSize(V(70000)), 70004);
  assert.equal(encodeField(V(5, 4), 'abc'), '\x00\x00\x00\x03abc  ');
  assert.equal(decodeField(V(5, 4), '\x00\x00\x00\x02abxyz'), 'ab');
  assert.throws(() => decodeField(V(5, 4), '\x00\x00\x00\x09abxyz'), error => error.status === 115);
  assert.throws(() => encodeField(V(3, 4), 'ABCD'), /ne tient pas/);
});
