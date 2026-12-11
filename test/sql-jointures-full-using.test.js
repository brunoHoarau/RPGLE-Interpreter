// SQL : FULL [OUTER] JOIN (lignes non appariées des deux côtés) et USING (jointure par colonnes de même nom)
const test = require('node:test');
const assert = require('node:assert/strict');
const { run, customersContext } = require('./helpers');

const HEAD = `dcl-s nm char(20);\ndcl-s id packed(5:0);\ndcl-s k packed(5:0);\ndcl-s v char(5);\ndcl-s w char(5);\n`;
function ctx() {
  const c = customersContext();   // clients 1 Dupont, 2 Martin, 3 Bernard (sans commande)
  c.tables.ORDERS = { columns: [], data: [
    { ID: 10, CUSTID: 1, TOTAL: 100 }, { ID: 11, CUSTID: 1, TOTAL: 50 }, { ID: 12, CUSTID: 2, TOTAL: 75 }, { ID: 13, CUSTID: 99, TOTAL: 5 },
  ] };
  c.tables.TA = { columns: [], data: [{ K: 1, J: 1, V: 'a1' }, { K: 2, J: 1, V: 'a2' }, { K: 3, J: 2, V: 'a3' }] };
  c.tables.TB = { columns: [], data: [{ K: 2, J: 1, W: 'b2' }, { K: 3, J: 9, W: 'b3' }, { K: 4, J: 1, W: 'b4' }] };
  return c;
}
const LOOP = (into, show) => `exec sql fetch c1 into ${into};\ndow sqlcod = 0;\n  dsply ${show};\n  exec sql fetch c1 into ${into};\nenddo;\n`;
const open = (select, into, show) => run(HEAD + `exec sql declare c1 cursor for ${select};\nexec sql open c1;\n` + LOOP(into, show), ctx());
const orders = (select) => open(select, ':nm, :id', `%trim(nm) + ' ' + %char(id)`);
const pairs = (select) => open(select, ':k, :v, :w', `%char(k) + ' ' + %trim(v) + ' ' + %trim(w)`);

test('FULL JOIN : paires, lignes de gauche sans paire et lignes de droite sans paire', () => {
  assert.deepEqual(orders(`select coalesce(c.name, '-'), coalesce(o.id, 0) from customers c full join orders o on c.id = o.custid order by c.id, o.id`),
    ['Dupont 10', 'Dupont 11', 'Martin 12', 'Bernard 0', '- 13']);
  assert.deepEqual(orders(`select coalesce(c.name, '-'), coalesce(o.id, 0) from customers c full outer join orders o on c.id = o.custid order by c.id, o.id`),
    ['Dupont 10', 'Dupont 11', 'Martin 12', 'Bernard 0', '- 13']);
});

test('FULL JOIN : WHERE sur NULL isole les lignes non appariées de chaque côté', () => {
  assert.deepEqual(orders(`select coalesce(c.name, '-'), coalesce(o.id, 0) from customers c full join orders o on c.id = o.custid where o.id is null or c.id is null order by o.id`),
    ['- 13', 'Bernard 0']);
});

test('FULL JOIN : ON pendant la jointure (une paire refusée par ON laisse les deux lignes non appariées)', () => {
  assert.deepEqual(orders(`select coalesce(c.name, '-'), coalesce(o.id, 0) from customers c full join orders o on c.id = o.custid and o.total > 60 order by o.id, c.id`),
    ['Dupont 10', '- 11', 'Martin 12', '- 13', 'Bernard 0']);
});

test('FULL JOIN et agrégat : COUNT(*) compte les lignes complétées, COUNT(col) ignore les NULL', () => {
  assert.deepEqual(open(`select count(*), count(o.id) from customers c full join orders o on c.id = o.custid`, ':k, :id', `%char(k) + ' ' + %char(id)`), ['5 4']);
});

test('USING : jointure interne, colonne commune non qualifiée', () => {
  assert.deepEqual(pairs(`select k, v, w from ta join tb using (k) order by k`), ['2 a2 b2', '3 a3 b3']);
  assert.deepEqual(pairs(`select k, v, w from ta inner join tb using (k) order by k`), ['2 a2 b2', '3 a3 b3']);
});

test('USING sur plusieurs colonnes : toutes doivent être égales', () => {
  assert.deepEqual(pairs(`select k, v, w from ta join tb using (k, j) order by k`), ['2 a2 b2']);
});

test('USING avec LEFT, RIGHT et FULL : la colonne commune vient de la table qui a la ligne', () => {
  assert.deepEqual(pairs(`select k, coalesce(v, '-'), coalesce(w, '-') from ta left join tb using (k) order by k`), ['1 a1 -', '2 a2 b2', '3 a3 b3']);
  assert.deepEqual(pairs(`select k, coalesce(v, '-'), coalesce(w, '-') from ta right join tb using (k) order by k`), ['2 a2 b2', '3 a3 b3', '4 - b4']);
  assert.deepEqual(pairs(`select k, coalesce(v, '-'), coalesce(w, '-') from ta full join tb using (k) order by k`), ['1 a1 -', '2 a2 b2', '3 a3 b3', '4 - b4']);
});

test('USING : alias de table, WHERE et GROUP BY sur la colonne commune', () => {
  assert.deepEqual(pairs(`select k, coalesce(v, '-'), coalesce(w, '-') from ta x full join tb y using (k) where k > 1 order by k`), ['2 a2 b2', '3 a3 b3', '4 - b4']);
  assert.deepEqual(open(`select k, count(*) from ta full join tb using (k) group by k order by k`, ':k, :id', `%char(k) + ' ' + %char(id)`), ['1 1', '2 1', '3 1', '4 1']);
});

test('USING : colonne absente d\'une des tables (-206) ou ambiguë à gauche (-203)', () => {
  const sqlcod = (text) => run(HEAD + `dcl-s code int(10);\nexec sql ${text};\ncode = sqlcod;\ndsply %char(code);`, ctx())[0];
  assert.equal(sqlcod(`select count(*) into :k from ta join tb using (v)`), '-206');
  assert.equal(sqlcod(`select count(*) into :k from ta a join ta b on a.k = b.k join tb using (k)`), '-203');
});

const STAR = (using, join = 'join') => run(HEAD + `dcl-s ja packed(5:0);\ndcl-s jb packed(5:0);\ndcl-s i1 int(5);\ndcl-s i2 int(5);\ndcl-s i3 int(5);\ndcl-s i4 int(5);\n` +
  `exec sql declare c1 cursor for select * from ta ${join} tb using (${using}) order by 1, 2;\nexec sql open c1;\n` +
  LOOP(':k, :ja :i1, :v :i2, :jb :i3, :w :i4', `%char(k) + ' ' + %char(ja) + ' ' + %trim(v) + ' ' + %char(jb) + ' ' + %trim(w)`), ctx());

test('USING : SELECT * donne la colonne commune une fois, en premier, puis les autres colonnes de gauche, puis de droite', () => {
  assert.deepEqual(STAR('k'), ['2 1 a2 1 b2', '3 2 a3 9 b3']);
});

test('USING : SELECT * avec FULL JOIN, la colonne commune vient de la table qui a la ligne', () => {
  assert.deepEqual(STAR('k', 'full join').map(l => l.split(' ')[0]), ['1', '2', '3', '4']);
  assert.equal(STAR('k', 'full join').length, 4);
});
