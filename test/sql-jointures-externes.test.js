// SQL : LEFT / RIGHT [OUTER] JOIN ; ON évalué pendant la jointure, WHERE après ; colonnes NULL côté non apparié
const test = require('node:test');
const assert = require('node:assert/strict');
const { run, customersContext } = require('./helpers');

const HEAD = `dcl-s nm char(20);\ndcl-s id packed(5:0);\ndcl-s total packed(9:2);\n`;
function ctx() {
  const c = customersContext();   // clients 1 Dupont, 2 Martin, 3 Bernard (sans commande)
  c.tables.ORDERS = { columns: [], data: [
    { ID: 10, CUSTID: 1, TOTAL: 100 }, { ID: 11, CUSTID: 1, TOTAL: 50 }, { ID: 12, CUSTID: 2, TOTAL: 75 }, { ID: 13, CUSTID: 99, TOTAL: 5 },
  ] };
  return c;
}
const LOOP = `exec sql fetch c1 into :nm, :id;\ndow sqlcod = 0;\n  dsply %trim(nm) + ' ' + %char(id);\n  exec sql fetch c1 into :nm, :id;\nenddo;\n`;
const rows = (select) => run(HEAD + `exec sql declare c1 cursor for ${select};\nexec sql open c1;\n` + LOOP, ctx());

test('LEFT JOIN : les lignes sans correspondance sont conservées, colonnes de droite à NULL', () => {
  assert.deepEqual(rows(`select c.name, coalesce(o.id, 0) from customers c left join orders o on c.id = o.custid order by c.id, o.id`),
    ['Dupont 10', 'Dupont 11', 'Martin 12', 'Bernard 0']);
  assert.deepEqual(rows(`select c.name, coalesce(o.id, 0) from customers c left outer join orders o on c.id = o.custid order by c.id, o.id`),
    ['Dupont 10', 'Dupont 11', 'Martin 12', 'Bernard 0']);
});

test('ON pendant la jointure, WHERE après : un filtre sur la table de droite dans WHERE élimine les lignes NULL', () => {
  assert.deepEqual(rows(`select c.name, coalesce(o.id, 0) from customers c left join orders o on c.id = o.custid and o.total > 60 order by c.id`),
    ['Dupont 10', 'Martin 12', 'Bernard 0']);
  assert.deepEqual(rows(`select c.name, o.id from customers c left join orders o on c.id = o.custid where o.total > 60 order by c.id`),
    ['Dupont 10', 'Martin 12']);
});

test('anti-jointure : WHERE colonne IS NULL ; COALESCE sur une colonne NULL', () => {
  assert.deepEqual(rows(`select c.name, c.id from customers c left join orders o on c.id = o.custid where o.id is null`), ['Bernard 3']);
  assert.deepEqual(rows(`select c.name, coalesce(o.total, -1) from customers c left join orders o on c.id = o.custid where c.id = 3`), ['Bernard -1']);
});

test('GROUP BY sur LEFT JOIN : COUNT(col) ignore les NULL, COUNT(*) compte la ligne complétée', () => {
  assert.deepEqual(rows(`select c.name, count(o.id) from customers c left join orders o on c.id = o.custid group by c.name order by c.name`),
    ['Bernard 0', 'Dupont 2', 'Martin 1']);
  assert.deepEqual(rows(`select c.name, count(*) from customers c left join orders o on c.id = o.custid group by c.name order by c.name`),
    ['Bernard 1', 'Dupont 2', 'Martin 1']);
});

test('RIGHT JOIN : toutes les lignes de droite, colonnes de gauche à NULL', () => {
  assert.deepEqual(rows(`select coalesce(c.name, '?'), o.id from customers c right join orders o on c.id = o.custid order by o.id`),
    ['Dupont 10', 'Dupont 11', 'Martin 12', '? 13']);
  assert.deepEqual(rows(`select coalesce(c.name, '?'), o.id from customers c right outer join orders o on c.id = o.custid where c.id is null`), ['? 13']);
});

test('jointures enchaînées : INNER puis LEFT, LEFT puis LEFT', () => {
  assert.deepEqual(rows(`select c.name, coalesce(d.id, 0) from customers c join orders o on c.id = o.custid left join customers d on d.id = o.custid + 1 order by o.id`),
    ['Dupont 2', 'Dupont 2', 'Martin 3']);
  assert.deepEqual(rows(`select c.name, coalesce(d.id, 0) from customers c left join orders o on c.id = o.custid left join customers d on d.id = o.custid + 1 order by c.id, o.id`),
    ['Dupont 2', 'Dupont 2', 'Martin 3', 'Bernard 0']);
});

test('LEFT / RIGHT JOIN sans ON : refus explicite ; FULL, EXCEPTION, NATURAL restent refusés', () => {
  for (const clause of ['customers c left join orders o', 'customers c right join orders o']) {
    assert.throws(() => run(HEAD + `exec sql select c.name into :nm from ${clause};`, ctx()), /ON/i, clause);
  }
  for (const clause of ['customers c full outer join orders o on c.id = o.custid', 'customers c left exception join orders o on c.id = o.custid']) {
    assert.throws(() => run(HEAD + `exec sql select c.name into :nm from ${clause};`, ctx()), /pas encore support/i, clause);
  }
});
