// SQL : INNER JOIN, CROSS JOIN, FROM a, b ; lignes composites, colonnes qualifiées ou nues, ambiguïté
const test = require('node:test');
const assert = require('node:assert/strict');
const { run, customersContext } = require('./helpers');

const HEAD = `dcl-s nm char(20);\ndcl-s id packed(5:0);\ndcl-s total packed(9:2);\n`;
function ctx() {
  const c = customersContext();
  c.tables.ORDERS = { columns: [], data: [
    { ID: 10, CUSTID: 1, TOTAL: 100 }, { ID: 11, CUSTID: 1, TOTAL: 50 }, { ID: 12, CUSTID: 2, TOTAL: 75 },
  ] };
  return c;
}
const one = (text) => run(HEAD + `exec sql ${text}; dsply %trim(nm); dsply %char(total); dsply %char(sqlcod);`, ctx());
const code = (text) => run(HEAD + `exec sql ${text}; dsply %char(sqlcod);`, ctx());
const LOOP = `exec sql fetch c1 into :id, :nm;\ndow sqlcod = 0;\n  dsply %char(id) + ' ' + %trim(nm);\n  exec sql fetch c1 into :id, :nm;\nenddo;\n`;
const rows = (select) => run(HEAD + `exec sql declare c1 cursor for ${select};\nexec sql open c1;\n` + LOOP, ctx());

test('INNER JOIN avec alias : colonnes des deux tables', () => {
  assert.deepEqual(one(`select c.name, o.total into :nm, :total from customers c join orders o on c.id = o.custid where o.id = 10`), ['Dupont', '100.00', '0']);
  assert.deepEqual(one(`select c.name, o.total into :nm, :total from customers c inner join orders o on o.custid = c.id where o.id = 12`), ['Martin', '75.00', '0']);
});

test('colonne nue : valide quand une seule table la possède', () => {
  assert.deepEqual(one(`select name, total into :nm, :total from customers c join orders o on c.id = custid where o.id = 11`), ['Dupont', '50.00', '0']);
});

test('FROM a, b et CROSS JOIN : produit cartésien filtré par WHERE', () => {
  assert.deepEqual(one(`select c.name, o.total into :nm, :total from customers c, orders o where c.id = o.custid and o.id = 12`), ['Martin', '75.00', '0']);
  assert.deepEqual(rows(`select c.id, o.id from customers c cross join orders o`).length, 9);
  assert.deepEqual(rows(`select c.id, c.name from customers c, orders o`).length, 9);
});

test('ON pendant la jointure : plusieurs conditions, fonctions, ORDER BY sur une colonne qualifiée', () => {
  assert.deepEqual(rows(`select o.id, c.name from customers c join orders o on c.id = o.custid and o.total > 60 order by o.id desc`), ['12 Martin', '10 Dupont']);
  assert.deepEqual(rows(`select o.id, c.name from customers c join orders o on upper(c.name) = 'DUPONT' and c.id = o.custid order by o.total`), ['11 Dupont', '10 Dupont']);
});

test('jointure de trois tables, de gauche à droite', () => {
  assert.deepEqual(rows(`select o.id, d.name from customers c join orders o on c.id = o.custid join customers d on d.id = o.custid + 1 order by o.id`), ['10 Martin', '11 Martin', '12 Bernard']);
});

test('auto-jointure : les deux occurrences se distinguent par leur alias', () => {
  assert.deepEqual(one(`select b.name, a.balance into :nm, :total from customers a join customers b on a.id < b.id where a.id = 1 and b.id = 2`), ['Martin', '1500.50', '0']);
});

test('colonne ambiguë : -203 ; colonne ou qualifieur inconnu, nom masqué : -206', () => {
  assert.deepEqual(code(`select id into :id from customers c join orders o on c.id = o.custid`), ['-203']);
  assert.deepEqual(code(`select c.name into :nm from customers c join orders o on id = custid`), ['-203']);
  assert.deepEqual(code(`select c.zzz into :nm from customers c join orders o on c.id = o.custid`), ['-206']);
  assert.deepEqual(code(`select z.name into :nm from customers c join orders o on c.id = o.custid`), ['-206']);
  assert.deepEqual(code(`select customers.name into :nm from customers c join orders o on c.id = o.custid`), ['-206']);
});

test('nom exposé en double : refusé à l\'analyse', () => {
  assert.deepEqual(code(`select c.name into :nm from customers c join orders c on 1 = 1`), ['-212']);
  assert.deepEqual(code(`select name into :nm from customers join customers on 1 = 1`), ['-212']);
});

test('un littéral texte contenant "c.id" ou "id" n\'est pas réécrit', () => {
  assert.deepEqual(rows(`select o.id, c.name from customers c join orders o on c.id = o.custid where c.name <> 'c.id' and o.id = 12`), ['12 Martin']);
});

test('ON sans condition (JOIN sans ON) et jointures non gérées : refus explicite', () => {
  for (const clause of ['customers c join orders o', 'customers c full join orders o on c.id = o.custid', 'customers c natural join orders o',
    'customers c join orders o using (id)', 'customers c exception join orders o on c.id = o.custid']) {
    assert.throws(() => run(HEAD + `exec sql select c.name into :nm from ${clause};`, ctx()), /(pas encore support|ON)/i, clause);
  }
});

test('agrégats et FETCH FIRST sur une jointure : calculés sur les lignes jointes', () => {
  assert.deepEqual(one(`select sum(o.total) into :total from customers c join orders o on c.id = o.custid where c.id = 1`), ['', '150.00', '0']);
  assert.deepEqual(one(`select count(*) into :total from customers c, orders o`), ['', '9.00', '0']);
  assert.deepEqual(one(`select c.name into :nm from customers c join orders o on c.id = o.custid order by o.total desc fetch first 1 row only`), ['Dupont', '.00', '0']);
});

test('GROUP BY et agrégat sur une jointure : une ligne par groupe', () => {
  const res = run(HEAD + `exec sql declare c1 cursor for select c.name, sum(o.total) from customers c join orders o on c.id = o.custid group by c.name order by c.name;\nexec sql open c1;\n`
    + `exec sql fetch c1 into :nm, :total;\ndow sqlcod = 0;\n  dsply %trim(nm) + ' ' + %char(total);\n  exec sql fetch c1 into :nm, :total;\nenddo;\n`, ctx());
  assert.deepEqual(res, ['Dupont 150.00', 'Martin 75.00']);
});

test('ORDER BY : un alias de la liste prime sur une colonne présente dans deux tables ; qualifié = colonne de la table', () => {
  assert.deepEqual(rows(`select o.id, c.name from customers c join orders o on c.id = o.custid order by o.id desc`), ['12 Martin', '11 Dupont', '10 Dupont']);
  assert.deepEqual(rows(`select o.total as id, c.name from customers c join orders o on c.id = o.custid order by id`), ['50 Dupont', '75 Martin', '100 Dupont']);
  assert.deepEqual(rows(`select o.total as id, c.name from customers c join orders o on c.id = o.custid order by o.id desc`), ['75 Martin', '50 Dupont', '100 Dupont']);
  assert.deepEqual(code(`select c.name into :nm from customers c join orders o on c.id = o.custid order by id fetch first 1 row only`), ['-203']);
});
