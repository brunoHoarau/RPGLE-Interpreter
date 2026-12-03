// SELECT INTO avec ORDER BY et FETCH FIRST : la première ligne du tri
const test = require('node:test');
const assert = require('node:assert/strict');
const { run, customersContext } = require('./helpers');

const HEAD = `dcl-s nm char(20);\ndcl-s total packed(9:2);\n`;

test('SELECT INTO avec ORDER BY et FETCH FIRST 1 ROW ONLY : la première ligne du tri', () => {
  assert.deepEqual(run(HEAD + `exec sql select name into :nm from customers order by balance desc fetch first 1 row only; dsply %trim(nm); dsply %char(sqlcod);`, customersContext()), ['Dupont', '0']);
  assert.deepEqual(run(HEAD + `exec sql select name into :nm from customers order by name fetch first 1 rows only; dsply %trim(nm);`, customersContext()), ['Bernard']);
});

test('SELECT INTO sans FETCH FIRST : plusieurs lignes restent -811', () => {
  assert.deepEqual(run(HEAD + `exec sql select name into :nm from customers order by name; dsply %char(sqlcod);`, customersContext()), ['-811']);
});

test('ORDER BY avec WHERE ; colonne ou numéro inconnu = erreur SQL (le programme continue)', () => {
  assert.deepEqual(run(HEAD + `exec sql select name into :nm from customers where id > 1 order by name desc fetch first row only; dsply %trim(nm);`, customersContext()), ['Martin']);
  assert.deepEqual(run(HEAD + `exec sql select name into :nm from customers order by zzz fetch first row only; dsply %char(sqlcod);`, customersContext()), ['-206']);
  assert.deepEqual(run(HEAD + `exec sql select name into :nm from customers order by 5 fetch first row only; dsply %char(sqlcod);`, customersContext()), ['-208']);
});

test('refus : ORDER BY sur une expression, clauses non gérées', () => {
  for (const clause of ['order by balance + 1', 'order by upper(name)', 'fetch first 0 rows only', 'for update of name']) {
    assert.throws(() => run(HEAD + `exec sql select name into :nm from customers ${clause};`, customersContext()), /pas encore support/i, clause);
  }
});

test('texte accentué : l\'ordre EBCDIC n\'est pas simulé, refus explicite', () => {
  const ctx = customersContext();
  ctx.tables.CUSTOMERS.data[0].NAME = 'Élodie';
  assert.throws(() => run(HEAD + `exec sql select name into :nm from customers order by name fetch first row only;`, ctx), /pas encore support/i);
});
