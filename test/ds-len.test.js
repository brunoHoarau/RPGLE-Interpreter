// DCL-DS LEN(n) : longueur de la structure de données, et son effet sur un fichier décrit par programme
const test = require('node:test');
const assert = require('node:assert/strict');
const { parse, run } = require('./helpers');

const FLAT = () => ({ programs: {}, tables: { F: { columns: [{ name: 'RECORD', type: 'char(10)' }], recordLength: 10,
  data: [{ RECORD: 'CLI       ' }, { RECORD: 'CLI001XYZ ' }] } } });

test('LEN(n) : littéral ou constante, sous-zones plus courtes permises', () => {
  const ds = src => parse(src).body.find(n => n.type === 'DataStructure');
  assert.equal(ds('dcl-ds e len(40) qualified; a char(4) pos(1); end-ds;').length, 40);
  assert.equal(ds('dcl-c LG 12;\ndcl-ds e len(LG) qualified; a char(4); end-ds;').length, 12);
  assert.equal(ds('dcl-ds e qualified; a char(4); end-ds;').length, undefined);
});

test('LEN(n) : refus précis', () => {
  assert.throws(() => parse('dcl-ds e len(0) qualified; a char(4); end-ds;'), /LEN\(0\).*1 et 16773104/);
  assert.throws(() => parse('dcl-ds e len(16773105) qualified; a char(4); end-ds;'), /LEN\(16773105\).*1 et 16773104/);
  assert.throws(() => parse('dcl-ds e len(x) qualified; a char(4); end-ds;'), /LEN\(X\).*pas encore support/i);
  assert.throws(() => parse('dcl-ds e len(3) qualified; a char(4); end-ds;'), /RNF3434.*longueur 3.*fin 4/);
  assert.throws(() => parse('dcl-ds e len(10) qualified; end-ds;'), /sans sous-zone.*tampon brut.*pas encore support/i);
  assert.throws(() => parse("dcl-ds e len(10) extname('F');"), /LEN.*EXTNAME|pas encore support/i);
  assert.throws(() => parse('dcl-ds a qualified; x char(4); end-ds; dcl-ds e len(10) likeds(a);'), /LEN.*LIKEDS/);
});

test('LEN(n) fixe la longueur de la DS : clé de 6 octets (CLI + blancs) et non partielle', () => {
  const prog = len => `dcl-f f disk(10) keyed(*char:6) keyloc(1);
dcl-ds k ${len} qualified; c char(3) pos(1); end-ds;
dcl-ds r qualified; id char(6) pos(1); end-ds;
k.c = 'CLI'; chain k f r; if %found(f); dsply 'trouvé'; else; dsply 'absent'; endif;`;
  assert.deepEqual(run(prog(''), FLAT()), ['trouvé']);        // clé partielle de 3 octets
  assert.deepEqual(run(prog('len(6)'), FLAT()), ['trouvé']);  // 'CLI   ' existe (première ligne)
  assert.throws(() => run(prog('len(7)'), FLAT()), /clé de 7 octets/);
});
