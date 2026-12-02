// Files : DCL-F QUALIFIED — formats nommés fichier.format, pas de zones globales, E/S par DS LIKEREC
const test = require('node:test');
const assert = require('node:assert/strict');
const { parse, run } = require('./helpers');
const NOT_SUPPORTED = /pas encore support/i;
function ctx() {
  return {
    programs: {},
    tables: {
      CLIENT: { format: 'CLIENTF', keys: ['NUMCLI'], unique: true,
                columns: [{ name: 'NUMCLI', type: 'packed(7:0)' }, { name: 'CLNOM', type: 'char(10)' }],
                data: [{ NUMCLI: 1, CLNOM: 'Dupont' }, { NUMCLI: 2, CLNOM: 'Martin' }] },
      ARCHIVE: { format: 'CLIENTF', keys: ['NUMCLI'], unique: true,
                 columns: [{ name: 'NUMCLI', type: 'packed(7:0)' }, { name: 'CLNOM', type: 'char(10)' }],
                 data: [{ NUMCLI: 9, CLNOM: 'Ancien' }] },
    },
  };
}
const HEAD = `dcl-f client keyed qualified usage(*input:*output:*update:*delete);
dcl-ds cli likerec(client.clientf : *all);
`;

test('QUALIFIED : READ et CHAIN dans une DS LIKEREC(fichier.format)', () => {
  const out = run(HEAD + `read client cli; dsply cli.clnom; chain 2 client cli; dsply cli.clnom; dsply %char(%found(client));`, ctx());
  assert.deepEqual(out, ['Dupont', 'Martin', '1']);
});

test('QUALIFIED : WRITE et UPDATE avec le format qualifié fichier.format', () => {
  const out = run(HEAD + `cli.numcli = 3; cli.clnom = 'Durand'; write client.clientf cli;
chain 3 client cli; cli.clnom = 'Dubois'; update client.clientf cli;
chain 3 client cli; dsply cli.clnom;`, ctx());
  assert.deepEqual(out, ['Dubois']);
});

test('QUALIFIED : deux fichiers de même format, sans RENAME', () => {
  const out = run(`dcl-f client keyed qualified; dcl-f archive keyed qualified;
dcl-ds a likerec(archive.clientf); dcl-ds c likerec(client.clientf);
read client c; read archive a; dsply c.clnom; dsply a.clnom;`, ctx());
  assert.deepEqual(out, ['Dupont', 'Ancien']);
});

test('QUALIFIED : pas de zones globales, DS résultat obligatoire, format non qualifié inconnu', () => {
  assert.throws(() => run(HEAD + `read client cli; dsply clnom;`, ctx()), /clnom/i);
  assert.throws(() => run(`dcl-f client keyed qualified; read client;`, ctx()), /DS résultat|LIKEREC/i);
  assert.throws(() => run(HEAD + `write clientf cli;`, ctx()), /CLIENTF.*inconnu/i);
});

test('QUALIFIED : refusé sur un fichier écran', () => {
  assert.throws(() => parse('dcl-f ecran workstn qualified;'), NOT_SUPPORTED);
});

test('QUALIFIED dans une procédure (fichier local)', () => {
  const out = run(`dcl-proc suivant;
  dcl-f client keyed qualified;
  dcl-ds cli likerec(client.clientf : *all);
  read client cli;
  dsply cli.clnom;
end-proc;
suivant();`, ctx());
  assert.deepEqual(out, ['Dupont']);
});
