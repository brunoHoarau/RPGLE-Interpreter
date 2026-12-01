// Files : DCL-F local (dans une procédure) — ouvert à chaque appel, fermé au retour, zones via une DS LIKEREC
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

test('DCL-F local : rouvert à chaque appel, la position ne survit pas', () => {
  const out = run(`
dcl-proc suivant;
  dcl-f client keyed;
  dcl-ds cli likerec(clientf);
  read client cli;
  dsply cli.clnom;
end-proc;
suivant(); suivant();`, ctx());
  assert.deepEqual(out, ['Dupont', 'Dupont']);
});

test('DCL-F local : INFDS locale, CHAIN et %FOUND', () => {
  const out = run(`
dcl-proc cherche;
  dcl-f client keyed infds(info);
  dcl-ds info; statut *status; routine *routine; end-ds;
  dcl-ds cli likerec(clientf);
  chain 9 client cli;
  dsply %char(statut); dsply routine; dsply %char(%status(client));
end-proc;
cherche();`, ctx());
  assert.deepEqual(out, ['12', 'cherche', '12']);
});

test('DCL-F local : USROPN fermé au retour, nom inconnu hors de la procédure', () => {
  assert.throws(() => run(`
dcl-proc p; dcl-f client keyed usropn; dcl-ds cli likerec(clientf); open client; read client cli; end-proc;
p();
read client;`, ctx()), /client/i);
});

test('DCL-F local : opération sans DS résultat refusée (pas de zones locales)', () => {
  assert.throws(() => run(`dcl-proc p; dcl-f client keyed; read client; end-proc; p();`, ctx()), /DS résultat/i);
});

test('DCL-F local : refus de STATIC, WORKSTN, INFDS global dans une procédure, récursion', () => {
  for (const src of [
    'dcl-proc p; dcl-f client static; end-proc;',
    'dcl-proc p; dcl-f ecran workstn; end-proc;',
    'dcl-f client infds(i); dcl-proc p; dcl-ds i; x *file; end-ds; end-proc;',
  ]) assert.throws(() => parse(src), NOT_SUPPORTED, src);
  assert.throws(() => run(`dcl-proc p; dcl-f client keyed; p(); end-proc; p();`, ctx()), NOT_SUPPORTED);
});
