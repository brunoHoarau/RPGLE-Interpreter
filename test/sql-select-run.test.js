// SELECT sur une seule table exécuté depuis l'arbre de l'instruction (select-run.ts) : ce que le découpage de texte gérait mal
const test = require('node:test');
const assert = require('node:assert/strict');
const { run, customersContext } = require('./helpers');

const HEAD = `dcl-s nm char(20);\ndcl-s w char(20);\ndcl-s total packed(9:2);\ndcl-s i int(10);\ndcl-s city char(20);\ndcl-s bal packed(9:2);\n`;
const sql = (body, show) => run(HEAD + `exec sql ${body}; ${show}`, customersContext());

test('mot-clé dans un littéral : FROM, WHERE, ORDER BY lus comme du texte', () => {
  assert.deepEqual(sql(`select 'FROM where order by' as w into :w from customers where id = 1`, 'dsply %trim(w);'), ['FROM where order by']);
  assert.deepEqual(sql(`select name into :nm from customers where name = 'a where b' or id = 3`, 'dsply %trim(nm);'), ['Bernard']);
});

test('parenthèses imbriquées dans la liste et dans WHERE', () => {
  assert.deepEqual(sql(`select ((id + 1) * 2) as d into :total from customers where ((id = 1) and (name = 'Dupont'))`, 'dsply %char(total);'), ['4.00']);
  assert.deepEqual(sql(`select name into :nm from customers where not (id = 1 or (id = 2 and city = 'Lyon'))`, 'dsply %trim(nm);'), ['Bernard']);
});

test('alias de la liste (AS ou sans AS) réutilisé dans ORDER BY', () => {
  assert.deepEqual(sql(`select balance * 2 as dbl into :total from customers order by dbl desc fetch first 1 row only`, 'dsply %char(total);'), ['3001.00']);
  assert.deepEqual(sql(`select name n into :nm from customers order by n desc fetch first 1 row only`, 'dsply %trim(nm);'), ['Martin']);
  assert.deepEqual(sql(`select upper(name) as u into :nm from customers order by u fetch first 1 row only`, 'dsply %trim(nm);'), ['BERNARD']);
});

test('ORDER BY sur expression et sur ordinal', () => {
  assert.deepEqual(sql(`select name into :nm from customers order by length(name), id fetch first 1 row only`, 'dsply %trim(nm);'), ['Dupont']);
  assert.deepEqual(sql(`select name, balance into :nm, :bal from customers order by 2 desc fetch first 1 row only`, 'dsply %trim(nm);'), ['Dupont']);
  assert.deepEqual(sql(`select name into :nm from customers order by 2`, 'dsply %char(sqlcod); dsply sqlstt;'), ['-125', '42805']);
});

test('corr.col et t.* avec alias de table', () => {
  assert.deepEqual(sql(`select c.name into :nm from customers c where c.id = 2 order by c.id`, 'dsply %trim(nm);'), ['Martin']);
  const rows = run(HEAD + `exec sql declare k1 cursor for select c.* from customers as c where c.id = 3 order by c.id;
exec sql open k1; exec sql fetch k1 into :i, :nm, :city, :bal; dsply %trim(nm); dsply %trim(city);`, customersContext());
  assert.deepEqual(rows, ['Bernard', 'Marseille']);
  const mixed = run(HEAD + `exec sql declare k2 cursor for select c.id, c.* from customers c where c.id = 1;
exec sql open k2; exec sql fetch k2 into :i, :i, :nm, :city, :bal; dsply %trim(nm);`, customersContext());
  assert.deepEqual(mixed, ['Dupont']);
});

test('qualifieur masqué par l\'alias ou inconnu : -206', () => {
  assert.deepEqual(sql(`select name into :nm from customers c where customers.id = 1`, 'dsply %char(sqlcod); dsply sqlstt;'), ['-206', '42703']);
  assert.deepEqual(sql(`select x.name into :nm from customers c`, 'dsply %char(sqlcod);'), ['-206']);
  assert.deepEqual(sql(`select name into :nm from customers c order by x.id`, 'dsply %char(sqlcod);'), ['-206']);
});

test('colonne inconnue : -206 en ORDER BY, erreur SQL dans une expression ; DISTINCT avant FETCH FIRST', () => {
  assert.deepEqual(sql(`select name into :nm from customers order by zzz`, 'dsply %char(sqlcod);'), ['-206']);
  const rows = run(HEAD + `exec sql declare k3 cursor for select distinct 1 as one from customers fetch first 2 rows only;
exec sql open k3; exec sql fetch k3 into :i; dsply %char(i); exec sql fetch k3 into :i; dsply %char(sqlcod);`, customersContext());
  assert.deepEqual(rows, ['1', '100']);
});
