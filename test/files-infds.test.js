// Files : INFDS (3c) — structure de données d'information de fichier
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
    },
  };
}
const HEAD = `dcl-f client keyed usage(*input:*output:*update:*delete) infds(info);
dcl-ds info;
  fichier *file;
  statut *status;
  codeop *opcode;
  routine *routine;
  format *record;
end-ds;
`;

test('INFDS : sous-champs mis à jour après READ', () => {
  const out = run(HEAD + `read client; dsply fichier; dsply %char(statut); dsply '[' + codeop + ']'; dsply format;`, ctx());
  assert.deepEqual(out, ['CLIENT', '0', '[READ F]', 'CLIENTF']);
});

test('INFDS : fin de fichier 00011, CHAIN absent 00012, opération et format', () => {
  const out = run(HEAD + `chain 9 client; dsply %char(statut); dsply '[' + codeop + ']';
setll *loval client; read client; read client; read client; dsply %char(statut); dsply '[' + codeop + ']';`, ctx());
  assert.deepEqual(out, ['12', '[CHAINF]', '11', '[READ F]']);
});

test('INFDS : WRITE en double (E) : statut 01021 et codeop sur le format', () => {
  const out = run(HEAD + `numcli = 1; clnom = 'x'; write(e) clientf; dsply %char(statut); dsply '[' + codeop + ']';
chain(e) 1 client; dsply %char(statut);`, ctx());
  assert.deepEqual(out, ['1021', '[WRITER]', '0']);
});

test('INFDS : *ROUTINE = *DETC dans le principal et ses sous-routines, nom de la procédure sinon', () => {
  const out = run(HEAD + `exsr lire;
dcl-proc lis; read client; dsply routine; end-proc;
begsr lire; read client; dsply routine; lis(); dsply routine; endsr;`, ctx());
  assert.deepEqual(out, ['*DETC', 'lis', 'lis']);
});

test('INFDS : POS(9) ouvert et POS(10) fin de fichier', () => {
  const out = run(`dcl-f client usropn infds(info);
dcl-ds info; ouvert ind pos(9); fin ind pos(10); end-ds;
dsply %char(ouvert); open client; read client; dsply %char(ouvert); read client; read client; dsply %char(fin);`, ctx());
  assert.deepEqual(out, ['0', '1', '1']);
});

test('INFDS : constructions refusées', () => {
  for (const src of [
    'dcl-f client infds(i); dcl-f client2 infds(i);',
    'dcl-f client infds(i); dcl-ds i; x *size; end-ds;',
    'dcl-f client infds(i); dcl-ds i; x char(8) pos(30); end-ds;',
    'dcl-f client infds(i); dcl-ds i; x char(8) pos(397); end-ds;',
    'dcl-f client infds(i); dcl-ds i qualified; x *file; end-ds;',
    'dcl-ds i; x *file; end-ds;',
  ]) {
    assert.throws(() => parse(src), NOT_SUPPORTED, src);
  }
});

test('%STATUS(fichier) : statut de la dernière opération, sans INFDS', () => {
  const out = run(`dcl-f client keyed usage(*input:*output);
dsply %char(%status(client));
chain 9 client; dsply %char(%status(client));
chain 1 client; dsply %char(%status(client));
setll *loval client; read client; read client; read client; dsply %char(%status(client));
numcli = 1; clnom = 'x'; write(e) clientf; dsply %char(%status(client)); dsply %char(%status);`, ctx());
  assert.deepEqual(out, ['0', '12', '0', '11', '1021', '1021']);
});

test('%STATUS(fichier) : fichier inconnu refusé, fichier écran non supporté', () => {
  assert.throws(() => parse('dsply %char(%status(nope));'), /nope/i);
});

test('INFDS : POS(397) numéro relatif de l\'enregistrement lu', () => {
  const out = run(`dcl-f client usage(*input) infds(info);
dcl-ds info; rrn int(10) pos(397); end-ds;
read client; dsply %char(rrn); read client; dsply %char(rrn); chain 1 client; dsply %char(rrn);`, ctx());
  assert.deepEqual(out, ['1', '2', '1']);
});
