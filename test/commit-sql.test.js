// COMMIT / ROLBK : SQL embarqué dans la même transaction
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

test('ROLLBACK SQL annule INSERT, UPDATE et DELETE', () => {
  const c = ctx();
  const data = c.tables.CLIENT.data;
  run(`
    exec sql insert into client (numcli, nom, solde) values (3, 'Neuf', 1);
    exec sql update client set solde = 0 where numcli = 1;
    exec sql delete from client where numcli = 2;
    exec sql rollback;
  `, c);
  assert.equal(soldes(c), '1:100,2:50');
  assert.equal(c.tables.CLIENT.data, data);
});

test('COMMIT SQL valide, le ROLLBACK suivant n\'annule que la suite', () => {
  const c = ctx();
  run(`
    exec sql update client set solde = 1 where numcli = 1;
    exec sql commit;
    exec sql update client set solde = 2 where numcli = 2;
    exec sql rollback;
  `, c);
  assert.equal(soldes(c), '1:1,2:50');
});

test('COMMIT et ROLBK natifs valident et annulent aussi le SQL, et inversement', () => {
  const c = ctx();
  run(`
    dcl-f client usage(*update) keyed commit;
    exec sql update client set solde = 1 where numcli = 1;
    rolbk;
    chain 2 client;
    solde = 9;
    update clientf;
    exec sql rollback;
  `, c);
  assert.equal(soldes(c), '1:100,2:50');
});

test('SQLCOD à 0 après COMMIT et ROLLBACK', () => {
  const out = run(`
    exec sql commit;
    dsply %char(sqlcod);
    exec sql rollback;
    dsply %char(sqlcod);
  `, ctx());
  assert.deepEqual(out, ['0', '0']);
});

test('fin anormale : ROLBK implicite du SQL aussi', () => {
  const c = ctx();
  assert.throws(() => run(`
    dcl-s zero int(10) inz(0);
    dcl-s a int(10);
    exec sql update client set solde = 0;
    a = 1 / zero;
  `, c));
  assert.equal(soldes(c), '1:100,2:50');
});

test('commitmentControl:false : ROLLBACK SQL en erreur, les écritures SQL ne sont pas annulables', () => {
  const c = ctx();
  assert.throws(() => run(`exec sql rollback;`, c, { commitmentControl: false }), /engagement/i);
  assert.throws(() => run(`
    dcl-s zero int(10) inz(0);
    dcl-s a int(10);
    exec sql update client set solde = 0;
    a = 1 / zero;
  `, c, { commitmentControl: false }));
  assert.equal(soldes(c), '1:0,2:0');
});
