// SQL DB2 for i : INSERT, UPDATE et DELETE avec sous-requêtes (résolues depuis l'arbre, portée de la table modifiée)
const test = require('node:test');
const assert = require('node:assert/strict');
const { run } = require('./helpers');

// Clients 1 Dupont, 2 Martin, 3 Bernard ; commandes : client 1 (100 et 50), client 2 (75)
const ctx = () => ({ programs: {}, tables: {
  CUST: { columns: [{ name: 'ID', type: 'INT' }, { name: 'NAME', type: 'CHAR(10)' }, { name: 'BEST', type: 'INT' }], data: [{ ID: 1, NAME: 'Dupont', BEST: 0 }, { ID: 2, NAME: 'Martin', BEST: 0 }, { ID: 3, NAME: 'Bernard', BEST: 0 }] },
  ORD: { columns: [{ name: 'CUSTID', type: 'INT' }, { name: 'TOTAL', type: 'INT' }, { name: 'NOTE', type: 'CHAR(20)' }], data: [{ CUSTID: 1, TOTAL: 100, NOTE: 'ord.custid' }, { CUSTID: 1, TOTAL: 50, NOTE: 'a' }, { CUSTID: 2, TOTAL: 75, NOTE: 'b' }] },
  ARCH: { columns: [{ name: 'CUSTID', type: 'INT' }, { name: 'TOTAL', type: 'INT' }], data: [] } } });
const rows = (context, table, ...columns) => context.tables[table].data.map(r => columns.map(c => r[c]).join(' '));

test('DELETE : le nom de la table désigne la ligne externe quand la sous-requête donne un alias à la même table', () => {
  const context = ctx();
  run(`exec sql delete from ord where total < (select avg(total) from ord o2 where o2.custid = ord.custid);`, context);
  assert.deepEqual(rows(context, 'ORD', 'CUSTID', 'TOTAL'), ['1 100', '2 75']);
});

test('UPDATE : un littéral de la sous-requête qui ressemble à une référence externe reste un littéral', () => {
  const context = ctx();
  run(`exec sql update cust set name = 'Gros' where exists (select 1 from ord where ord.custid = cust.id and ord.note = 'ord.custid');`, context);
  assert.deepEqual(rows(context, 'CUST', 'NAME'), ['Gros', 'Martin', 'Bernard']);
});

test('UPDATE ... SET col = (sous-requête scalaire corrélée à la ligne modifiée)', () => {
  const context = ctx();
  run(`exec sql update cust set best = (select max(total) from ord o where o.custid = cust.id);`, context);
  assert.deepEqual(rows(context, 'CUST', 'ID', 'BEST'), ['1 100', '2 75', '3 ']);
});

test('UPDATE ... SET col = (sous-requête non corrélée) et sous-requête qui renvoie plusieurs lignes : -811, rien modifié', () => {
  const context = ctx();
  run(`exec sql update cust set best = (select max(total) from ord) where id = 1;`, context);
  assert.deepEqual(rows(context, 'CUST', 'BEST'), ['100', '0', '0']);
  const out = run(`dcl-s n int(10);\nexec sql update cust set best = (select total from ord);\ndsply %char(sqlcod);`, context);
  assert.deepEqual(out, ['-811']);
  assert.deepEqual(rows(context, 'CUST', 'BEST'), ['100', '0', '0']);
});

test('INSERT ... VALUES avec sous-requête scalaire', () => {
  const context = ctx();
  run(`exec sql insert into cust (id, name, best) values ((select max(id) + 1 from cust), 'Nouveau', 0);`, context);
  assert.deepEqual(rows(context, 'CUST', 'ID', 'NAME'), ['1 Dupont', '2 Martin', '3 Bernard', '4 Nouveau']);
});

test('INSERT ... SELECT : jointure, sous-requête corrélée, lignes lues avant l\'insertion', () => {
  const context = ctx();
  run(`exec sql insert into arch (custid, total) select o.custid, o.total from ord o join cust c on c.id = o.custid where c.name <> 'Martin';`, context);
  assert.deepEqual(rows(context, 'ARCH', 'CUSTID', 'TOTAL'), ['1 100', '1 50']);
  run(`exec sql insert into arch (custid, total) select id, (select count(*) from ord o where o.custid = c.id) from cust c;`, context);
  assert.deepEqual(rows(context, 'ARCH', 'CUSTID', 'TOTAL').slice(2), ['1 2', '2 1', '3 0']);
  run(`exec sql insert into arch (custid, total) select custid, total from arch;`, context);
  assert.equal(context.tables.ARCH.data.length, 10);
});

test('INSERT ... SELECT : nombre de colonnes différent : -117, rien inséré', () => {
  const context = ctx();
  assert.deepEqual(run(`exec sql insert into arch (custid, total) select id from cust;\ndsply %char(sqlcod);\ndsply sqlstt;`, context), ['-117', '42802']);
  assert.equal(context.tables.ARCH.data.length, 0);
});

test('clause WHERE non booléenne et colonne inconnue : refus, aucune ligne modifiée', () => {
  const context = ctx();
  assert.throws(() => run(`exec sql delete from cust where id + 1;`, context), /Clause WHERE non booléenne : id \+ 1/);
  assert.equal(context.tables.CUST.data.length, 3);
  assert.deepEqual(run(`exec sql update cust set best = 1 where exists (select 1 from ord where ord.custid = cust.zzz);\ndsply %char(sqlcod);`, context), ['-206']);
  assert.deepEqual(rows(context, 'CUST', 'BEST'), ['0', '0', '0']);
});
