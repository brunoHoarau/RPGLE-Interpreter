// SQL DB2 for i : table dérivée (sous-requête dans FROM) avec son nom de corrélation
const test = require('node:test');
const assert = require('node:assert/strict');
const { run } = require('./helpers');

const ctx = () => ({ programs: {}, tables: {
  ART: { columns: [{ name: 'CAT', type: 'CHAR(3)' }, { name: 'QTE', type: 'INT' }],
    data: [{ CAT: 'a', QTE: 1 }, { CAT: 'b', QTE: 2 }, { CAT: 'a', QTE: 3 }, { CAT: 'b', QTE: 4 }, { CAT: 'c', QTE: 5 }] },
  CATS: { columns: [{ name: 'CODE', type: 'CHAR(3)' }, { name: 'LIB', type: 'CHAR(10)' }],
    data: [{ CODE: 'a', LIB: 'Alpha' }, { CODE: 'b', LIB: 'Beta' }, { CODE: 'c', LIB: 'Gamma' }] } } });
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

test('table dérivée : agrégat dans la sous-requête, filtre et tri dans la requête externe', () => {
  assert.deepEqual(pairs('select cat, total from (select cat, sum(qte) as total from art group by cat) as s where total > 4 order by total desc'),
    ['b 6', 'c 5', '100']);
});

test('table dérivée : nom de corrélation sans AS, colonnes qualifiées, liste de noms de colonnes', () => {
  assert.deepEqual(pairs('select s.cat, s.total from (select cat, sum(qte) as total from art group by cat) s order by s.cat'), ['a 4', 'b 6', 'c 5', '100']);
  assert.deepEqual(pairs('select x, y from (select cat, sum(qte) from art group by cat) as s (x, y) order by x'), ['a 4', 'b 6', 'c 5', '100']);
});

test('table dérivée jointe à une table', () => {
  assert.deepEqual(pairs('select k.lib, s.total from cats k join (select cat, sum(qte) as total from art group by cat) s on k.code = s.cat order by k.lib'),
    ['Alpha 4', 'Beta 6', 'Gamma 5', '100']);
});

test('table dérivée imbriquée, et variable hôte évaluée à l\'ouverture', () => {
  assert.deepEqual(pairs('select cat, qte from (select cat, qte from (select * from art where qte > 2) as a) as b order by qte'), ['a 3', 'b 4', 'c 5', '100']);
  assert.deepEqual(run(HEAD + `dcl-s mini int(10) inz(4);
exec sql select count(*) into :n from (select qte from art where qte >= :mini) as t;
dsply %char(n);`, ctx()), ['2']);
});

test('refus : table dérivée sans nom de corrélation (obligatoire dans Db2 for i)', () => {
  assert.throws(() => run(HEAD + 'exec sql select count(*) into :n from (select qte from art);', ctx()), /pas encore support/i);
});
