// SQL : SELECT à plusieurs sources exécuté depuis l'arbre (select-join.ts), sans renommage de texte ; ce que le découpage de texte gérait mal
const test = require('node:test');
const assert = require('node:assert/strict');
const { run, customersContext } = require('./helpers');

const HEAD = `dcl-s nm char(20);\ndcl-s id char(20);\ndcl-s tot packed(9:2);\n`;
function ctx() {
  const c = customersContext();   // clients 1 Dupont/Paris, 2 Martin/Lyon, 3 Bernard/Marseille (sans commande)
  c.tables.ORDERS = { columns: [], data: [
    { ID: 10, CUSTID: 1, TOTAL: 100, REGION: 'N' }, { ID: 11, CUSTID: 1, TOTAL: 50, REGION: 'S' }, { ID: 12, CUSTID: 2, TOTAL: 75, REGION: 'N' },
  ] };
  c.tables.REGIONS = { columns: [], data: [{ CODE: 'N', LABEL: 'Nord' }, { CODE: 'S', LABEL: 'Sud' }] };
  c.tables.ODD = { columns: [], data: [{ S0__X: 7, ID: 1 }, { S0__X: 8, ID: 2 }] };
  return c;
}
const LOOP = `exec sql fetch c1 into :nm, :id;\ndow sqlcod = 0;\n  dsply %trim(nm) + ' ' + %trim(id);\n  exec sql fetch c1 into :nm, :id;\nenddo;\n`;
const rows = (select, head = HEAD) => run(head + `exec sql declare c1 cursor for ${select};\nexec sql open c1;\n` + LOOP, ctx());

test('mots-clés et alias dans une chaîne d\'une jointure : ni ON, ni JOIN, ni WHERE ne coupent le texte', () => {
  assert.deepEqual(rows(`select c.name, o.id from customers c join orders o on c.id = o.custid and 'x on y join z where' <> c.city where o.id > 10 and c.name <> ' order by from ' order by o.id`),
    ['Dupont 11', 'Martin 12']);
  assert.deepEqual(rows(`select c.name || ' join o.id ', o.id from customers c join orders o on c.id = o.custid where o.id = 12`), ['Martin join o.id 12']);
});

test('colonne dont le nom ressemble à une clé interne (S0__X)', () => {
  assert.deepEqual(rows(`select c.name, d.s0__x from customers c join odd d on c.id = d.id order by d.s0__x desc`), ['Martin 8', 'Dupont 7']);
  assert.deepEqual(rows(`select c.name, s0__x from customers c join odd d on c.id = d.id where s0__x = 7`), ['Dupont 7']);
});

test('jointure de trois tables avec alias', () => {
  assert.deepEqual(rows(`select c.name, r.label from customers c join orders o on c.id = o.custid join regions r on r.code = o.region order by o.id`), ['Dupont Nord', 'Dupont Sud', 'Martin Nord']);
  assert.deepEqual(rows(`select c.name, r.label from customers c, orders o, regions r where c.id = o.custid and r.code = o.region and r.label = 'Sud'`), ['Dupont Sud']);
});

test('trois tables, jointures externes en chaîne : NULL propagé', () => {
  assert.deepEqual(rows(`select c.name, coalesce(r.label, 'aucune') from customers c left join orders o on c.id = o.custid and o.total > 60 left join regions r on r.code = o.region order by c.id, o.id`),
    ['Dupont Nord', 'Martin Nord', 'Bernard aucune']);
});

test('corr.* avec jointure externe : toutes les colonnes de la table, NULL du côté non apparié', () => {
  const head = `dcl-s a1 packed(5:0);\ndcl-s a2 packed(5:0);\ndcl-s a3 packed(9:2);\ndcl-s a4 char(2);\ndcl-s i1 int(5);\ndcl-s i2 int(5);\ndcl-s i3 int(5);\ndcl-s i4 int(5);\n`;
  assert.deepEqual(run(head + `exec sql select o.* into :a1:i1, :a2:i2, :a3:i3, :a4:i4 from customers c left join orders o on c.id = o.custid where c.id = 3; dsply %char(sqlcod); dsply %char(i1) + %char(i2) + %char(i3) + %char(i4);`, ctx()), ['0', '-1-1-1-1']);
  assert.deepEqual(run(head + `exec sql select o.* into :a1, :a2, :a3, :a4 from customers c left join orders o on c.id = o.custid where c.id = 2; dsply %char(a1); dsply %trim(a4);`, ctx()), ['12', 'N']);
});

test('agrégat sur jointure groupée avec expression de groupe', () => {
  assert.deepEqual(rows(`select upper(substr(c.name, 1, 1)), sum(o.total) from customers c join orders o on c.id = o.custid group by upper(substr(c.name, 1, 1)) order by 1`),
    ['D 150', 'M 75']);
  assert.deepEqual(rows(`select o.region, count(*) from customers c join orders o on c.id = o.custid group by o.region having sum(o.total) > 100 order by o.region`), ['N 2']);
});

test('ORDER BY sur un alias de la liste dans une jointure, y compris quand il masque une colonne', () => {
  assert.deepEqual(rows(`select c.name as n, o.total as t from customers c join orders o on c.id = o.custid order by t desc`), ['Dupont 100', 'Martin 75', 'Dupont 50']);
  assert.deepEqual(rows(`select c.name as city, o.id from customers c join orders o on c.id = o.custid order by city desc, o.id`), ['Martin 12', 'Dupont 10', 'Dupont 11']);
});

test('colonne ambiguë (-203), inconnue (-206), corrélation en double (-212) : le message cite alias.COLONNE', () => {
  const code = (cols, from) => run(HEAD + `exec sql select ${cols} into :id from ${from}; dsply %char(sqlcod);`, ctx());
  assert.deepEqual(code('id', 'customers c join orders o on c.id = o.custid'), ['-203']);
  assert.deepEqual(code('o.nope', 'customers c join orders o on c.id = o.custid'), ['-206']);
  assert.deepEqual(code('c.id', 'customers c join orders c on c.id = c.custid'), ['-212']);
});

test('USING : colonne fusionnée, ligne non appariée complétée de NULL', () => {
  assert.deepEqual(rows(`select c.name, id from customers c left join odd d using (id) order by id desc`), ['Bernard 3', 'Martin 2', 'Dupont 1']);
});
