// COMMIT / ROLBK : fichiers natifs sous contrôle d'engagement
const test = require('node:test');
const assert = require('node:assert/strict');
const { run } = require('./helpers');

function ctx() {
  return {
    programs: {},
    tables: {
      CLIENT: {
        format: 'CLIENTF', keys: ['NUMCLI'], unique: true,
        columns: [{ name: 'NUMCLI', type: 'packed(7:0)' }, { name: 'NOM', type: 'char(10)' }, { name: 'SOLDE', type: 'packed(9:2)' }],
        data: [{ NUMCLI: 1, NOM: 'Dupont', SOLDE: 100 }, { NUMCLI: 2, NOM: 'Martin', SOLDE: 50 }],
      },
    },
  };
}
const soldes = c => c.tables.CLIENT.data.map(r => `${r.NUMCLI}:${r.SOLDE}`).join(',');

test('COMMIT sans effet visible, identifiant évalué', () => {
  const c = ctx();
  run(`
    dcl-f client usage(*update) keyed commit;
    dcl-s id char(10) inz('FIN');
    chain 1 client;
    solde = 7;
    update clientf;
    commit;
    commit 'ETAPE1';
    commit id;
  `, c);
  assert.equal(soldes(c), '1:7,2:50');
});

test('ROLBK restaure un UPDATE', () => {
  const c = ctx();
  const data = c.tables.CLIENT.data;
  const out = run(`
    dcl-f client usage(*update) keyed commit;
    chain 1 client;
    solde = 999;
    update clientf;
    chain 1 client;
    dsply %char(solde);
    rolbk;
    chain 1 client;
    dsply %char(solde);
  `, c);
  assert.deepEqual(out, ['999.00', '100.00']);
  assert.equal(c.tables.CLIENT.data, data);
  assert.equal(soldes(c), '1:100,2:50');
});

test('ROLBK supprime un WRITE et restaure un DELETE', () => {
  const c = ctx();
  run(`
    dcl-f client usage(*update:*output:*delete) keyed commit;
    numcli = 3;
    nom = 'Neuf';
    solde = 1;
    write clientf;
    delete 1 client;
    rolbk;
  `, c);
  assert.equal(soldes(c), '1:100,2:50');
});

test('fichier sans COMMIT : écritures immédiates, non annulées', () => {
  const c = ctx();
  run(`
    dcl-f client usage(*update) keyed;
    chain 1 client;
    solde = 5;
    update clientf;
    rolbk;
  `, c);
  assert.equal(soldes(c), '1:5,2:50');
});

test('COMMIT(indicateur) : participe seulement si ON à l\'OPEN', () => {
  for (const [init, expected] of [['*on', '1:100,2:50'], ['*off', '1:5,2:50']]) {
    const c = ctx();
    run(`
      dcl-f client usage(*update) keyed usropn commit(*in50);
      *in50 = ${init};
      open client;
      chain 1 client;
      solde = 5;
      update clientf;
      rolbk;
    `, c);
    assert.equal(soldes(c), expected);
  }
});

test('COMMIT(variable indicateur)', () => {
  const c = ctx();
  run(`
    dcl-s actif ind inz(*on);
    dcl-f client usage(*update) keyed usropn commit(actif);
    open client;
    chain 1 client;
    solde = 5;
    update clientf;
    rolbk;
  `, c);
  assert.equal(soldes(c), '1:100,2:50');
});

test('COMMIT puis ROLBK : seul ce qui suit le COMMIT est annulé', () => {
  const c = ctx();
  run(`
    dcl-f client usage(*update) keyed commit;
    chain 1 client;
    solde = 11;
    update clientf;
    commit;
    chain 2 client;
    solde = 22;
    update clientf;
    rolbk;
  `, c);
  assert.equal(soldes(c), '1:11,2:50');
});

test('fin normale : validation implicite, rien à annuler ensuite', () => {
  const c = ctx();
  run(`
    dcl-f client usage(*update) keyed commit;
    chain 1 client;
    solde = 33;
    update clientf;
  `, c);
  run(`dcl-f client usage(*update) keyed commit; rolbk;`, c);
  assert.equal(soldes(c), '1:33,2:50');
});

test('fin anormale : ROLBK implicite', () => {
  const c = ctx();
  assert.throws(() => run(`
    dcl-f client usage(*update) keyed commit;
    dcl-s a int(10);
    dcl-s zero int(10) inz(0);
    chain 1 client;
    solde = 44;
    update clientf;
    a = 1 / zero;
  `, c));
  assert.equal(soldes(c), '1:100,2:50');
});

test('COMMIT(E) et ROLBK(E) remettent %STATUS à 0', () => {
  const out = run(`
    dcl-f client usage(*update) keyed commit;
    commit(e);
    dsply %char(%status);
    rolbk(e);
    dsply %char(%status);
    if %error;
      dsply 'erreur';
    endif;
  `, ctx());
  assert.deepEqual(out, ['0', '0']);
});

test('commitmentControl:false : COMMIT/ROLBK en erreur, (E) intercepte', () => {
  assert.throws(() => run(`commit;`, ctx(), { commitmentControl: false }), /engagement/i);
  assert.throws(() => run(`rolbk;`, ctx(), { commitmentControl: false }), /engagement/i);
  const out = run(`
    rolbk(e);
    dsply %char(%status);
    if %error;
      dsply 'erreur';
    endif;
  `, ctx(), { commitmentControl: false });
  assert.deepEqual(out, ['802', 'erreur']);
});

test('commitmentControl:false : OPEN d\'un fichier COMMIT échoue (01217), sans COMMIT tout va bien', () => {
  const c = ctx();
  assert.throws(() => run(`dcl-f client usage(*update) keyed commit;`, c, { commitmentControl: false }), /01217|engagement/i);
  const out = run(`
    dcl-f client usage(*update) keyed usropn commit;
    open(e) client;
    dsply %char(%status);
  `, c, { commitmentControl: false });
  assert.deepEqual(out, ['1217']);
  run(`dcl-f client usage(*update) keyed; chain 1 client; solde = 1; update clientf;`, c, { commitmentControl: false });
  assert.equal(soldes(c), '1:1,2:50');
});

test('CLOSE ne valide ni n\'annule', () => {
  const c = ctx();
  run(`
    dcl-f client usage(*update) keyed commit;
    chain 1 client;
    solde = 8;
    update clientf;
    close client;
    rolbk;
  `, c);
  assert.equal(soldes(c), '1:100,2:50');
});

test('un nom de variable commit reste utilisable', () => {
  assert.deepEqual(run(`dcl-s commit int(10); commit = 4; dsply %char(commit);`), ['4']);
});
