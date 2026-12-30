// SQL DB2 for i : sous-requêtes corrélées (la sous-requête référence une colonne de la requête externe), réévaluées pour chaque ligne externe
const test = require('node:test');
const assert = require('node:assert/strict');
const { run } = require('./helpers');

// Clients 1 Dupont, 2 Martin, 3 Bernard ; commandes : client 1 (100 et 50), client 2 (75)
const ctx = () => ({ programs: {}, tables: {
  CUST: { columns: [{ name: 'ID', type: 'INT' }, { name: 'NAME', type: 'CHAR(10)' }], data: [{ ID: 1, NAME: 'Dupont' }, { ID: 2, NAME: 'Martin' }, { ID: 3, NAME: 'Bernard' }] },
  ORD: { columns: [{ name: 'CUSTID', type: 'INT' }, { name: 'TOTAL', type: 'INT' }], data: [{ CUSTID: 1, TOTAL: 100 }, { CUSTID: 1, TOTAL: 50 }, { CUSTID: 2, TOTAL: 75 }] } } });
const HEAD = `dcl-s c char(10);\ndcl-s n int(10);\n`;
// Lit un curseur de (texte, entier) et affiche « texte entier »
const pairs = select => run(HEAD + `exec sql declare c1 cursor for ${select};
exec sql open c1;
exec sql fetch c1 into :c, :n;
dow sqlcod = 0;
  dsply %trim(c) + ' ' + %char(n);
  exec sql fetch c1 into :c, :n;
enddo;
dsply %char(sqlcod);`, ctx());

test('EXISTS et NOT EXISTS corrélés, avec alias de la requête externe', () => {
  assert.deepEqual(pairs('select name, id from cust c where exists (select 1 from ord o where o.custid = c.id) order by id'), ['Dupont 1', 'Martin 2', '100']);
  assert.deepEqual(pairs('select name, id from cust c where not exists (select 1 from ord o where o.custid = c.id)'), ['Bernard 3', '100']);
});

test('sous-requête scalaire corrélée dans la liste du SELECT et dans le WHERE', () => {
  assert.deepEqual(pairs('select name, (select count(*) from ord o where o.custid = c.id) from cust c order by id'), ['Dupont 2', 'Martin 1', 'Bernard 0', '100']);
  assert.deepEqual(pairs('select name, id from cust c where 60 < (select max(total) from ord o where o.custid = c.id) order by id'), ['Dupont 1', 'Martin 2', '100']);
});

test('IN corrélé ; référence par le nom de la table, ou sans qualifieur (colonne absente de la sous-requête)', () => {
  assert.deepEqual(pairs('select name, id from cust where id in (select custid from ord where total > cust.id * 60) order by id'), ['Dupont 1', '100']);
  assert.deepEqual(pairs('select name, id from cust where exists (select 1 from ord where custid = id) order by id'), ['Dupont 1', 'Martin 2', '100']);
});

test('DELETE et UPDATE avec sous-requête corrélée', () => {
  const context = ctx();
  run(`exec sql delete from cust where not exists (select 1 from ord where ord.custid = cust.id);`, context);
  assert.deepEqual(context.tables.CUST.data.map(r => r.NAME), ['Dupont', 'Martin']);
  run(`exec sql update cust set name = 'Gros' where 100 <= (select max(total) from ord where ord.custid = cust.id);`, context);
  assert.deepEqual(context.tables.CUST.data.map(r => r.NAME), ['Gros', 'Martin']);
});

test('colonne inconnue partout : -206 ; requête externe à plusieurs tables : acceptée (trois lignes jointes : -811 de INTO)', () => {
  assert.deepEqual(run(HEAD + 'exec sql select name into :c from cust c where exists (select 1 from ord o where o.custid = c.zzz);\ndsply %char(sqlcod);', ctx()), ['-206']);
  assert.deepEqual(run(HEAD + 'exec sql select c.name into :c from cust c join ord o on o.custid = c.id where exists (select 1 from ord x where x.custid = c.id);\ndsply %char(sqlcod);', ctx()), ['-811']);
});
