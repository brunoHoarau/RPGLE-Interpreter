// SQL DB2 for i : expressions contenant des agrégats ou des colonnes de groupe (SUM(x) + 1, UPPER(cat)), avec ou sans GROUP BY
const test = require('node:test');
const assert = require('node:assert/strict');
const { run } = require('./helpers');

const ctx = () => ({ programs: {}, tables: { ART: {
  columns: [{ name: 'CAT', type: 'CHAR(3)' }, { name: 'QTE', type: 'INT' }],
  data: [{ CAT: 'b', QTE: 2 }, { CAT: 'a', QTE: 1 }, { CAT: 'a', QTE: 3 }, { CAT: 'b', QTE: 4 }, { CAT: 'c', QTE: 5 }] } } });
const HEAD = `dcl-s c char(3);\ndcl-s n int(10);\ndcl-s q int(10);\n`;
// Lit un curseur de (texte, entier) et affiche « texte entier »
const pairs = select => run(HEAD + `exec sql declare c1 cursor for ${select};
exec sql open c1;
exec sql fetch c1 into :c, :n;
dow sqlcod = 0;
  dsply %trim(c) + ' ' + %char(n);
  exec sql fetch c1 into :c, :n;
enddo;
dsply %char(sqlcod);`, ctx());
const code = select => run(HEAD + `exec sql ${select};\ndsply %char(sqlcod);`, ctx());

test('agrégat dans une expression, par groupe', () => {
  assert.deepEqual(pairs('select cat, sum(qte) + 1 from art group by cat'), ['a 5', 'b 7', 'c 6', '100']);
  assert.deepEqual(pairs('select cat, count(*) * 10 from art group by cat'), ['a 20', 'b 20', 'c 10', '100']);
});

test('expression sur une colonne de groupe, et mélange avec un agrégat', () => {
  assert.deepEqual(pairs('select upper(cat), count(*) from art group by cat'), ['A 2', 'B 2', 'C 1', '100']);
  assert.deepEqual(pairs('select cat, max(qte) - min(qte) from art group by cat'), ['a 2', 'b 2', 'c 0', '100']);
});

test('sans GROUP BY : une seule ligne', () => {
  assert.deepEqual(run(HEAD + `exec sql select sum(qte) * 2, count(*) + 1 into :q, :n from art;\ndsply %char(q) + ' ' + %char(n);`, ctx()), ['30 6']);
});

test('HAVING et ORDER BY sur une expression d\'agrégats', () => {
  assert.deepEqual(pairs('select cat, sum(qte) from art group by cat having sum(qte) + 1 > 5 order by cat'), ['b 6', 'c 5', '100']);
  assert.deepEqual(pairs('select cat, count(*) from art group by cat order by sum(qte) * -1'), ['b 2', 'c 1', 'a 2', '100']);
});

test('erreurs : colonne non groupée dans une expression (-122), colonne inconnue (-206)', () => {
  assert.deepEqual(code('select qte + 1, count(*) into :q, :n from art group by cat'), ['-122']);
  assert.deepEqual(code('select sum(zzz) + 1 into :q from art'), ['-206']);
});

// Casse mêlée : GROUP BY UPPER(cat) regroupe 'a' et 'A'
const mixed = () => ({ programs: {}, tables: { ART: {
  columns: [{ name: 'CAT', type: 'CHAR(3)' }, { name: 'QTE', type: 'INT' }],
  data: [{ CAT: 'a', QTE: 1 }, { CAT: 'A', QTE: 2 }, { CAT: 'b', QTE: 4 }, { CAT: 'B', QTE: 8 }, { CAT: 'c', QTE: 16 }] } } });
const mixedPairs = select => run(HEAD + `exec sql declare c1 cursor for ${select};
exec sql open c1;
exec sql fetch c1 into :c, :n;
dow sqlcod = 0;
  dsply %trim(c) + ' ' + %char(n);
  exec sql fetch c1 into :c, :n;
enddo;
dsply %char(sqlcod);`, mixed());

test('GROUP BY sur une expression : la même expression dans la liste, l\'ORDER BY ou une autre expression', () => {
  assert.deepEqual(mixedPairs('select upper(cat), sum(qte) from art group by upper(cat)'), ['A 3', 'B 12', 'C 16', '100']);
  assert.deepEqual(mixedPairs('select upper(cat), count(*) from art group by upper(cat) order by upper(cat) desc'), ['C 1', 'B 2', 'A 2', '100']);
  assert.deepEqual(mixedPairs('select lower(upper(cat)), sum(qte) + 1 from art group by upper(cat)'), ['a 4', 'b 13', 'c 17', '100']);
});

test('GROUP BY sur une expression : une colonne seule de la liste n\'est plus groupée (-122), colonne inconnue (-206)', () => {
  assert.deepEqual(code('select cat, count(*) into :c, :n from art group by upper(cat)'), ['-122']);
  assert.deepEqual(code('select count(*) into :n from art group by upper(zzz)'), ['-206']);
});

test('HAVING répétant une expression du GROUP BY, avec ou sans agrégat ; colonne seule = -119', () => {
  assert.deepEqual(mixedPairs("select upper(cat), sum(qte) from art group by upper(cat) having upper(cat) <> 'B'"), ['A 3', 'C 16', '100']);
  assert.deepEqual(mixedPairs("select upper(cat), sum(qte) from art group by upper(cat) having lower(upper(cat)) = 'b' or sum(qte) > 15"), ['B 12', 'C 16', '100']);
  assert.deepEqual(code("select count(*) into :n from art group by upper(cat) having cat = 'a'"), ['-119']);
});

test('GROUP BY : numéro refusé, agrégat = -120', () => {
  assert.throws(() => run(HEAD + 'exec sql select count(*) into :n from art group by 1;', ctx()), /pas encore support/i);
  assert.deepEqual(code('select count(*) into :n from art group by sum(qte)'), ['-120']);
});

test('GROUP BY : une variable hôte est interdite par Db2 for i (refus explicite)', () => {
  assert.throws(() => run(HEAD + "exec sql select count(*) into :n from art group by cat || :c;", ctx()), /pas encore support/i);
});
