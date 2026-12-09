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

const TPL = `dcl-f modele keyed template usage(*input:*output) extdesc('CLIENT');
`;

test('TEMPLATE + LIKEFILE : deux fichiers sur le modèle, chacun sur sa table (EXTFILE)', () => {
  const out = run(TPL + `dcl-f c1 likefile(modele) extfile('CLIENT');
dcl-f c2 likefile(modele) extfile('ARCHIVE');
dcl-ds a likerec(c1.clientf); dcl-ds b likerec(c2.clientf);
read c1 a; read c2 b; dsply a.clnom; dsply b.clnom;`, ctx());
  assert.deepEqual(out, ['Dupont', 'Ancien']);
});

test('LIKEFILE : USAGE et KEYED hérités du modèle ; EXTFILE absent = fichier du nom de l’enfant, pas celui du modèle', () => {
  const out = run(TPL + `dcl-f client likefile(modele);
dcl-ds a likerec(client.clientf : *all);
a.numcli = 5; a.clnom = 'Neuf'; write client.clientf a; chain 5 client a; dsply a.clnom;`, ctx());
  assert.deepEqual(out, ['Neuf']);
  assert.throws(() => run(TPL + `dcl-f c1 likefile(modele);`, ctx()), /C1/);
});

test('LIKEFILE : mots-clés imposés par le modèle ou implicites refusés', () => {
  for (const word of ['usage(*input)', 'keyed', 'rename(clientf:cf)', 'prefix(x_)', "extdesc('ARCHIVE')", 'qualified']) {
    assert.throws(() => parse(TPL + `dcl-f c1 likefile(modele) ${word} extfile('CLIENT');`), /LIKEFILE/, word);
  }
});

test('TEMPLATE : pas implicitement qualifié, aucune zone ; QUALIFIED explicite qualifie ses formats', () => {
  const out = run(`dcl-f modele keyed template extdesc('CLIENT');
dcl-ds a likerec(clientf);
dcl-f client keyed qualified;
dcl-ds b likerec(client.clientf);
read client b; dsply b.clnom;`, ctx());
  assert.deepEqual(out, ['Dupont']);
  assert.throws(() => run(`dcl-f modele keyed template qualified extdesc('CLIENT'); dcl-ds a likerec(clientf);`, ctx()), /CLIENTF/);
});

test('notation qualifiée sur un fichier non qualifié : RNF7591 ; format non qualifié d’un fichier qualifié : RNF7030', () => {
  assert.throws(() => run(`dcl-f client keyed usage(*input:*output); dcl-ds a likerec(clientf : *all); write client.clientf a;`, ctx()), /RNF7591/);
  assert.throws(() => run(HEAD + `write clientf cli;`, ctx()), /RNF7030/);
});

test('TEMPLATE : aucune entrée-sortie sur le modèle', () => {
  assert.throws(() => run(TPL + `dcl-ds a likerec(clientf); read modele a;`, ctx()), /TEMPLATE|modèle/i);
});

test('LIKEFILE : refus (fichier non TEMPLATE, modèle inconnu, WORKSTN)', () => {
  assert.throws(() => parse(`dcl-f client keyed; dcl-f c1 likefile(client) extfile('CLIENT');`), /TEMPLATE/);
  assert.throws(() => parse(`dcl-f c1 likefile(inconnu) extfile('CLIENT');`), /inconnu/i);
  assert.throws(() => parse(`dcl-f ecran workstn template;`), NOT_SUPPORTED);
});
