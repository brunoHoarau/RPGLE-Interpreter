// SQL DB2 for i : sous-requêtes et tables dérivées exécutées depuis l'arbre du SELECT, avec une chaîne de portées (aucun texte SQL réécrit)
const test = require('node:test');
const assert = require('node:assert/strict');
const { run } = require('./helpers');

// Clients 1 Dupont, 2 Martin, 3 Bernard ; commandes : client 1 (100 et 50), client 2 (75)
const ctx = () => ({ programs: {}, tables: {
  CUST: { columns: [{ name: 'ID', type: 'INT' }, { name: 'NAME', type: 'CHAR(10)' }], data: [{ ID: 1, NAME: 'Dupont' }, { ID: 2, NAME: 'Martin' }, { ID: 3, NAME: 'Bernard' }] },
  ORD: { columns: [{ name: 'CUSTID', type: 'INT' }, { name: 'TOTAL', type: 'INT' }], data: [{ CUSTID: 1, TOTAL: 100 }, { CUSTID: 1, TOTAL: 50 }, { CUSTID: 2, TOTAL: 75 }] },
  T: { columns: [{ name: 'K', type: 'CHAR(5)' }, { name: 'J', type: 'CHAR(5)' }], data: [{ K: 'J', J: 'J2' }] },
  U: { columns: [{ name: 'V', type: 'CHAR(5)' }, { name: 'W', type: 'CHAR(5)' }], data: [{ V: 'J', W: 'J2' }, { V: 'Z', W: 'Z' }] } } });
const HEAD = `dcl-s c char(10);\ndcl-s n int(10);\n`;
// Lit un curseur de (texte, entier) et affiche « texte entier », puis SQLCOD
const pairs = select => run(HEAD + `exec sql declare c1 cursor for ${select};
exec sql open c1;
exec sql fetch c1 into :c, :n;
dow sqlcod = 0;
  dsply %trim(c) + ' ' + %char(n);
  exec sql fetch c1 into :c, :n;
enddo;
dsply %char(sqlcod);`, ctx());

test('sous-requête scalaire corrélée dans une requête à plusieurs tables (référence à un alias de la jointure)', () => {
  assert.deepEqual(pairs('select c.name, o.total from cust c join ord o on o.custid = c.id where o.total = (select max(total) from ord x where x.custid = c.id) order by c.id'),
    ['Dupont 100', 'Martin 75', '100']);
});

test('EXISTS corrélé dans une requête à plusieurs tables, colonne externe sans qualifieur', () => {
  assert.deepEqual(pairs('select c.name, o.total from cust c join ord o on o.custid = c.id where exists (select 1 from ord x where x.custid = c.id and x.total > 90) order by o.total'),
    ['Dupont 50', 'Dupont 100', '100']);
  assert.deepEqual(pairs('select name, total from cust, ord where custid = id and total >= all (select total from ord x where x.custid = id) order by id'),
    ['Dupont 100', 'Martin 75', '100']);
});

test('corrélée dans la liste du SELECT d\'une jointure', () => {
  assert.deepEqual(pairs('select c.name, (select count(*) from ord x where x.custid = c.id) from cust c left join ord o on o.custid = c.id and o.total > 60 order by c.id, 2'),
    ['Dupont 2', 'Martin 1', 'Bernard 0', '100']);
});

test('mot-clé FROM et nom de corrélation dans une chaîne de la sous-requête : pas pris pour une table de la sous-requête', () => {
  assert.deepEqual(pairs("select name, id from cust c where exists (select 1 from ord o where o.custid = c.id and 'a from c b' <> 'z') order by id"), ['Dupont 1', 'Martin 2', '100']);
});

test('valeur d\'une colonne externe égale au nom d\'une autre colonne externe', () => {
  assert.deepEqual(pairs('select k, 1 from t where exists (select 1 from u where v = k and w = j)'), ['J 1', '100']);
});

test('corrélée à deux niveaux : la sous-requête interne référence la requête la plus externe', () => {
  assert.deepEqual(pairs('select name, id from cust c where exists (select 1 from ord o where o.custid = c.id and o.total > (select avg(total) from ord x where x.custid = c.id)) order by id'),
    ['Dupont 1', '100']);
});

test('table dérivée dont le WHERE contient une sous-requête, dans une jointure', () => {
  assert.deepEqual(pairs('select c.name, d.mx from cust c join (select custid, max(total) as mx from ord where total > (select min(total) from ord) group by custid) d on d.custid = c.id order by c.id'),
    ['Dupont 100', 'Martin 75', '100']);
});

test('table dérivée seule : liste de colonnes, tri, et sous-requête dans la liste de la dérivée', () => {
  assert.deepEqual(pairs('select a, b from (select name, (select count(*) from ord o where o.custid = c.id) from cust c) d (a, b) order by b desc, a'),
    ['Dupont 2', 'Martin 1', 'Bernard 0', '100']);
});

test('table dérivée : nombre de noms de colonnes différent (-158) et nom de corrélation obligatoire', () => {
  assert.deepEqual(run(HEAD + 'exec sql select a into :c from (select name from cust) d (a, b);\ndsply %char(sqlcod);', ctx()), ['-158']);
  assert.throws(() => run(HEAD + 'exec sql select name into :c from (select name from cust);', ctx()), /nom de corr/i);
});

test('sous-requête scalaire sur plusieurs lignes (-811), IN, ligne (a, b) IN', () => {
  assert.deepEqual(run(HEAD + 'exec sql select name into :c from cust c where id = (select custid from ord o where o.custid = c.id);\ndsply %char(sqlcod);', ctx()), ['-811']);
  assert.deepEqual(pairs('select name, id from cust where (id, 100) in (select custid, total from ord) order by id'), ['Dupont 1', '100']);
});
