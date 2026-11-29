// API moteur pour la bibliothèque de tests : call, mockCalls, tables
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { parse } = require('./helpers');
const { Interpreter } = require(path.join(__dirname, '..', 'out', 'interpreter'));

const CALLER = `
  dcl-pr calctax extpgm('CALCTAX');
    amount packed(7:2) const;
  end-pr;
`;

test('call renvoie les paramètres finaux', () => {
  const ast = parse(`
    dcl-pi *n;
      a packed(7:2);
    end-pi;
    a = a * 2;
  `);
  assert.deepEqual(new Interpreter().call(ast, [5.5]), [11]);
});

test('call accepte un programme sans paramètre', () => {
  assert.deepEqual(new Interpreter().call(parse(`dcl-s x int(10);\nx = 1;`), []), []);
});

test('mockCalls enregistre nom et paramètres', () => {
  const ctx = { tables: {}, programs: { CALCTAX: { calls: [{}] } } };
  const it = new Interpreter(ctx);
  it.execute(parse(`${CALLER}\ncalctax(100);`));
  assert.deepEqual(it.mockCalls, [{ program: 'CALCTAX', args: [{ name: 'amount', value: 100 }] }]);
});

test('mockCalls contient l\'appel dont le bouchon lève une erreur', () => {
  const ctx = { tables: {}, programs: { CALCTAX: { calls: [{ error: 'boom' }] } } };
  const it = new Interpreter(ctx);
  assert.throws(() => it.execute(parse(`${CALLER}\ncalctax(7);`)));
  assert.equal(it.mockCalls.length, 1);
  assert.equal(it.mockCalls[0].program, 'CALCTAX');
  assert.equal(it.mockCalls[0].args[0].value, 7);
});

test('tables reflète un INSERT SQL et un WRITE natif', () => {
  const ctx = {
    tables: {
      T: { columns: [{ name: 'ID', type: 'int(10)' }], data: [] },
      CLIENT: { format: 'CLIENTF', keys: ['NUMCLI'], columns: [{ name: 'NUMCLI', type: 'int(10)' }, { name: 'NOM', type: 'char(10)' }], data: [] },
    },
  };
  const it = new Interpreter(ctx);
  it.execute(parse(`
    dcl-f client usage(*output);
    exec sql insert into t (id) values (1);
    numcli = 5;
    nom = 'DUPONT';
    write clientf;
  `));
  assert.equal(it.tables, ctx.tables);
  assert.equal(it.tables.T.data.length, 1);
  assert.equal(it.tables.CLIENT.data.length, 1);
});
