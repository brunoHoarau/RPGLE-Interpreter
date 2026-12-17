// SQL DB2 for i : agrégat dont l'argument est une expression (SUM(a*2)) ou précédé de DISTINCT / ALL (COUNT(DISTINCT x))
const test = require('node:test');
const assert = require('node:assert/strict');
const { run } = require('./helpers');

const ctx = () => ({ programs: {}, tables: { ART: {
  columns: [{ name: 'CAT', type: 'CHAR(3)' }, { name: 'QTE', type: 'INT' }, { name: 'PRIX', type: 'DECIMAL(7,2)' }],
  data: [{ CAT: 'b', QTE: 2, PRIX: 0.1 }, { CAT: 'a', QTE: 1, PRIX: 0.2 }, { CAT: 'a', QTE: 2, PRIX: null }, { CAT: 'b', QTE: 2, PRIX: 0.1 }, { CAT: 'c', QTE: 5, PRIX: 1.5 }] } } });
const HEAD = `dcl-s c char(3);\ndcl-s n int(10);\ndcl-s q int(10);\ndcl-s t packed(11:2);\n`;
const one = (select, show = '%char(n)') => run(HEAD + `exec sql ${select};\ndsply ${show};\ndsply %char(sqlcod);`, ctx());
const pairs = select => run(HEAD + `exec sql declare c1 cursor for ${select};
exec sql open c1;
exec sql fetch c1 into :c, :n;
dow sqlcod = 0;
  dsply %trim(c) + ' ' + %char(n);
  exec sql fetch c1 into :c, :n;
enddo;
dsply %char(sqlcod);`, ctx());

test('SUM, MIN, MAX, COUNT d\'une expression', () => {
  assert.deepEqual(one('select sum(qte * 2) into :n from art'), ['24', '0']);
  assert.deepEqual(one('select max(qte + 10), min(qte - 1) into :n, :q from art', '%char(n) + " " + %char(q)'), ['15 0', '0']);
  assert.deepEqual(one('select count(qte + 1) into :n from art'), ['5', '0']);
});

test('expression et NULL : une valeur NULL est ignorée', () => {
  assert.deepEqual(one('select count(prix * 2) into :n from art'), ['4', '0']);
  assert.deepEqual(one('select sum(prix * 10) into :t from art', '%char(t)'), ['19.00', '0']);
});

test('expression avec fonction, parenthèses et colonnes multiples', () => {
  assert.deepEqual(one('select sum((qte + 1) * (qte - 1)) into :n from art'), ['33', '0']);
  assert.deepEqual(one('select max(abs(qte - 3)) into :n from art'), ['2', '0']);
});

test('DISTINCT : COUNT, SUM, MIN et MAX ; ALL ne change rien', () => {
  assert.deepEqual(one('select count(distinct qte) into :n from art'), ['3', '0']);
  assert.deepEqual(one('select sum(distinct qte) into :n from art'), ['8', '0']);
  assert.deepEqual(one('select count(distinct cat) into :n from art'), ['3', '0']);
  assert.deepEqual(one('select count(all qte) into :n from art'), ['5', '0']);
  assert.deepEqual(one('select max(distinct qte) into :n from art'), ['5', '0']);
  assert.deepEqual(one('select count(distinct prix) into :n from art'), ['3', '0']);   // NULL ignoré, 0.1 compté une fois
});

test('DISTINCT sur une expression', () => {
  assert.deepEqual(one('select count(distinct qte * 2) into :n from art'), ['3', '0']);
  assert.deepEqual(one('select sum(distinct qte * 2) into :n from art'), ['16', '0']);
});

test('par groupe, dans HAVING, dans une expression', () => {
  assert.deepEqual(pairs('select cat, sum(qte * 2) from art group by cat'), ['a 6', 'b 8', 'c 10', '100']);
  assert.deepEqual(pairs('select cat, count(distinct qte) from art group by cat'), ['a 2', 'b 1', 'c 1', '100']);
  assert.deepEqual(pairs('select cat, count(*) from art group by cat having sum(qte * 2) > 7'), ['b 2', 'c 1', '100']);
  assert.deepEqual(pairs('select cat, sum(qte * 2) + count(distinct qte) from art group by cat'), ['a 8', 'b 9', 'c 11', '100']);
  assert.deepEqual(pairs('select cat, count(*) from art group by cat order by sum(qte * 2) desc'), ['c 1', 'b 2', 'a 2', '100']);
});

test('SUM d\'une expression non numérique : -402 ; colonne inconnue : -206 ; agrégat imbriqué : -120', () => {
  assert.deepEqual(one('select sum(cat || \'x\') into :n from art', '"x"'), ['x', '-402']);
  assert.deepEqual(one('select sum(zzz * 2) into :n from art', '"x"'), ['x', '-206']);
  assert.deepEqual(one('select sum(max(qte)) into :n from art', '"x"'), ['x', '-120']);
});
