// Fichiers décrits par programme : lecture, positionnement, clés (fichier plat de 40 octets de la spec)
const test = require('node:test');
const assert = require('node:assert/strict');
const { run } = require('./helpers');

const row = (id, nom, solde, nb) => {
  const { encodeField } = require('../out/files/record-codec');
  const P = (n, d) => ({ type: 'DataType', typeName: 'packed', length: n, decimals: d });
  const I = { type: 'DataType', typeName: 'int', length: 10 };
  return id.padEnd(6) + nom.padEnd(15) + encodeField(P(9, 2), solde) + encodeField(I, nb) + '2026-12-03';
};
const ctx = (extra = {}) => ({ programs: {}, tables: { FICPLAT: {
  columns: [{ name: 'RECORD', type: 'char(40)' }], recordLength: 40, ...extra,
  data: [{ RECORD: row('CLI002', 'Martin', 20.5, 3) }, { RECORD: row('CLI001', 'Dupont', 123.45, 258) }, { RECORD: row('CLI010', 'Durand', -5, 1) }],
} } });
const DCL = "dcl-f ficplat disk(40) keyed(*char:6) keyloc(1);\n";
const DS = `dcl-ds enreg qualified;
  idclient char(6) pos(1);
  nomclient char(15) pos(7);
  solde packed(9:2) pos(22);
  nbcmd int(10) pos(27);
  datemaj char(10) pos(31);
end-ds;\n`;

test('CHAIN : trouvé, sous-zones décodées (char, packed, int)', () => {
  const out = run(DCL + DS + `chain 'CLI001' ficplat enreg;
if %found(ficplat); dsply enreg.nomclient; dsply enreg.solde; dsply enreg.nbcmd; dsply enreg.datemaj; endif;`, ctx());
  assert.deepEqual(out, ['Dupont', '123.45', '258', '2026-12-03']);
});

test('CHAIN : clé absente, %FOUND faux', () => {
  assert.deepEqual(run(DCL + DS + `chain 'CLI999' ficplat enreg; if not %found(ficplat); dsply 'absent'; endif;`, ctx()), ['absent']);
});

test('READ : ordre de la clé jusqu\'à %EOF ; READP en sens inverse', () => {
  assert.deepEqual(run(DCL + DS + `read ficplat enreg; dow not %eof(ficplat); dsply enreg.idclient; read ficplat enreg; enddo;`, ctx()),
    ['CLI001', 'CLI002', 'CLI010']);
  assert.deepEqual(run(DCL + DS + `setgt *hival ficplat; readp ficplat enreg; dsply enreg.idclient;`.replace('*hival', '*end'), ctx()), ['CLI010']);
});

test('SETLL puis READ ; clé partielle sur SETLL, CHAIN et READE', () => {
  assert.deepEqual(run(DCL + DS + `setll 'CLI002' ficplat; read ficplat enreg; dsply enreg.idclient;`, ctx()), ['CLI002']);
  assert.deepEqual(run(DCL + DS + `setll 'CLI00' ficplat; read ficplat enreg; dsply enreg.idclient;`, ctx()), ['CLI001']);
  assert.deepEqual(run(DCL + DS + `chain 'CLI01' ficplat enreg; dsply enreg.idclient;`, ctx()), ['CLI010']);
  assert.deepEqual(run(DCL + DS + `reade 'CLI00' ficplat enreg; dow not %eof(ficplat); dsply enreg.idclient; reade 'CLI00' ficplat enreg; enddo;`, ctx()),
    ['CLI001', 'CLI002']);
});

test('clé plus longue que la clé du fichier refusée', () => {
  assert.throws(() => run(DCL + DS + `setll 'CLI0011' ficplat;`, ctx()), /clé de 7 octets.*6/i);
});

test('DS plus courte : troncature ; DS plus longue : blancs', () => {
  const court = `dcl-ds c qualified; id char(6) pos(1); end-ds;\n`;
  assert.deepEqual(run(DCL + court + `chain 'CLI001' ficplat c; dsply c.id;`, ctx()), ['CLI001']);
  const long = `dcl-ds l qualified; id char(6) pos(1); fin char(10) pos(45); end-ds;\n`;
  assert.deepEqual(run(DCL + long + `chain 'CLI001' ficplat l; dsply '[' + l.fin + ']';`, ctx()), ['[          ]']);
});

test('clé numérique : variable packed encodée en octets', () => {
  const numCtx = { programs: {}, tables: { NUMF: { columns: [{ name: 'RECORD', type: 'char(8)' }], recordLength: 8,
    data: [{ RECORD: '\x00\x00\x12\x34\x5F' + 'abc' }, { RECORD: '\x00\x00\x99\x99\x9F' + 'xyz' }] } } };
  const prog = `dcl-f numf disk(8) keyed(*char:5) keyloc(1);
dcl-ds e qualified; cle packed(9:0) pos(1); lib char(3) pos(6); end-ds;
dcl-s k packed(9:0);
k = 12345; chain k numf e; dsply e.lib;
k = 99999; chain k numf e; dsply e.lib;`;
  assert.deepEqual(run(prog, numCtx), ['abc', 'xyz']);
});

test('opération sans DS, fichier plat sans clé : refus précis', () => {
  assert.throws(() => run(DCL + `read ficplat;`, ctx()), /structure de données/);
  const sansCle = { programs: {}, tables: { P: { columns: [{ name: 'RECORD', type: 'char(2)' }], recordLength: 2, data: [{ RECORD: 'AB' }, { RECORD: 'CD' }] } } };
  assert.deepEqual(run(`dcl-f p disk(2); dcl-ds d qualified; v char(2) pos(1); end-ds; read p d; dsply d.v; read p d; dsply d.v;`, sansCle), ['AB', 'CD']);
});

test('sous-zone date(*iso) d\'un fichier plat : lecture et écriture', () => {
  const c = ctx();
  const prog = `dcl-f ficplat disk(40) usage(*update:*output) keyed(*char:6) keyloc(1);
dcl-ds e qualified; id char(6) pos(1); datemaj date(*iso) pos(31); end-ds;
chain 'CLI001' ficplat e; dsply %char(e.datemaj);
e.datemaj = %date('2026-01-02'); update ficplat e;
chain 'CLI001' ficplat e; dsply %char(e.datemaj);`;
  assert.deepEqual(run(prog, c), ['2026-12-03', '2026-01-02']);
  assert.equal(c.tables.FICPLAT.data.find(r => r.RECORD.startsWith('CLI001')).RECORD.slice(30, 40), '2026-01-02');
});

test('sous-zone varchar d\'un fichier plat : lecture, écriture, longueur hors limites (RNX0115)', () => {
  const c = { programs: {}, tables: { V: { columns: [{ name: 'RECORD', type: 'char(8)' }], recordLength: 8,
    data: [{ RECORD: '\x00\x03IBM   ' }, { RECORD: '\x40\x40      ' }] } } };
  const head = `dcl-f v disk(8) usage(*update:*output); dcl-ds e qualified; lib varchar(6) pos(1); end-ds;\n`;
  assert.deepEqual(run(head + `read v e; dsply e.lib; dsply %char(%len(e.lib));`, c), ['IBM', '3']);
  run(head + `read v e; e.lib = 'XY'; update v e;`, c);
  assert.equal(c.tables.V.data[0].RECORD, '\x00\x02XY    ');
  assert.throws(() => run(head + `read v e; read v e;`, c), error => error.status === 115);
});
