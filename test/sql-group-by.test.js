// SQL DB2 for i : GROUP BY, HAVING, ORDER BY sur des groupes
const test = require('node:test');
const assert = require('node:assert/strict');
const { run } = require('./helpers');

const art = rows => ({ programs: {}, tables: { ART: {
  columns: [{ name: 'CAT', type: 'CHAR(3)' }, { name: 'QTE', type: 'INT' }, { name: 'PRIX', type: 'DECIMAL(7,2)' }], data: rows } } });
const ROWS = () => [
  { CAT: 'B', QTE: 2, PRIX: 5 }, { CAT: 'A', QTE: 1, PRIX: 10.5 }, { CAT: 'A', QTE: 3, PRIX: 2.25 },
  { CAT: 'B', QTE: 4, PRIX: null }, { CAT: 'C', QTE: 5, PRIX: 1 },
];
const HEAD = `dcl-s c char(3);\ndcl-s n int(10);\ndcl-s q int(10);\ndcl-s p packed(11:2);\n`;
// Lit un curseur de (cat, count, sum(qte)) et affiche « cat count sum »
const groups = (select, ctx = art(ROWS())) => run(HEAD + `exec sql declare c1 cursor for ${select};
exec sql open c1;
exec sql fetch c1 into :c, :n, :q;
dow sqlcod = 0;
  dsply %trim(c) + ' ' + %char(n) + ' ' + %char(q);
  exec sql fetch c1 into :c, :n, :q;
enddo;
dsply %char(sqlcod);`, ctx);

test('GROUP BY : une ligne par groupe, agrégats par groupe, groupes triés par clé en l\'absence d\'ORDER BY', () => {
  assert.deepEqual(groups('select cat, count(*), sum(qte) from art group by cat'), ['A 2 4', 'B 2 6', 'C 1 5', '100']);
});

test('HAVING : filtre sur agrégats et variables hôtes', () => {
  assert.deepEqual(groups('select cat, count(*), sum(qte) from art group by cat having count(*) > 1'), ['A 2 4', 'B 2 6', '100']);
  const prog = HEAD + `dcl-s mini int(10) inz(5);
exec sql declare c1 cursor for select cat, count(*), sum(qte) from art group by cat having sum(qte) >= :mini and cat <> 'C';
exec sql open c1; exec sql fetch c1 into :c, :n, :q; dsply %trim(c) + ' ' + %char(q);
exec sql fetch c1 into :c, :n, :q; dsply %char(sqlcod);`;
  assert.deepEqual(run(prog, art(ROWS())), ['B 6', '100']);
});

test('ORDER BY sur un groupe : colonne de groupe, agrégat, numéro de colonne', () => {
  assert.deepEqual(groups('select cat, count(*), sum(qte) from art group by cat order by cat desc'), ['C 1 5', 'B 2 6', 'A 2 4', '100']);
  assert.deepEqual(groups('select cat, count(*), sum(qte) from art group by cat order by count(*) desc, cat'), ['A 2 4', 'B 2 6', 'C 1 5', '100']);
  assert.deepEqual(groups('select cat, count(*), sum(qte) from art group by cat order by 3 desc'), ['B 2 6', 'C 1 5', 'A 2 4', '100']);
  assert.deepEqual(groups('select cat, count(*), sum(qte) from art group by cat order by sum(prix) desc, cat'), ['A 2 4', 'B 2 6', 'C 1 5', '100']);
});

test('AVG par groupe (colonne INT déclarée), plusieurs colonnes de groupe, FETCH FIRST', () => {
  const prog = HEAD + `exec sql declare c1 cursor for select cat, avg(qte), count(*) from art group by cat order by 2 desc fetch first 1 row only;
exec sql open c1; exec sql fetch c1 into :c, :q, :n; dsply %trim(c) + ' ' + %char(q);`;
  assert.deepEqual(run(prog, art(ROWS())), ['C 5']);
  const two = [{ CAT: 'A', QTE: 1, PRIX: 1 }, { CAT: 'A', QTE: 1, PRIX: 2 }, { CAT: 'A', QTE: 2, PRIX: 3 }];
  assert.deepEqual(groups('select cat, qte, count(*) from art group by cat, qte', art(two)), ['A 1 2', 'A 2 1', '100']);
});

test('NULL : un seul groupe pour toutes les valeurs NULL (en dernier) ; blancs de fin d\'un CHAR ignorés', () => {
  const rows = [{ CAT: null, QTE: 1, PRIX: 0 }, { CAT: 'A', QTE: 2, PRIX: 0 }, { CAT: null, QTE: 3, PRIX: 0 }, { CAT: 'A  ', QTE: 4, PRIX: 0 }];
  const prog = HEAD + `dcl-s k int(10);
exec sql declare c1 cursor for select count(*), sum(qte) from art group by cat order by cat;
exec sql open c1;`;
  // la colonne de groupe n'est pas dans la liste : seuls les agrégats sont rendus ; 2 groupes (A et A   ensemble, NULL ensemble)
  assert.deepEqual(run(prog + `exec sql fetch c1 into :n, :q; dsply %char(n); exec sql fetch c1 into :n, :q; dsply %char(n); exec sql fetch c1 into :n, :q; dsply %char(sqlcod);`, art(rows)), ['2', '2', '100']);
});

test('aucun groupe sur un ensemble vide : SQLCOD 100 ; sans GROUP BY, toujours une ligne', () => {
  assert.deepEqual(groups('select cat, count(*), sum(qte) from art where qte > 99 group by cat'), ['100']);
  assert.deepEqual(run(HEAD + `exec sql select count(*) into :n from art where qte > 99; dsply %char(n); dsply %char(sqlcod);`, art(ROWS())), ['0', '0']);
});

test('HAVING sans GROUP BY : un groupe unique, la ligne n\'existe que si la condition est vraie', () => {
  assert.deepEqual(run(HEAD + `exec sql select count(*) into :n from art having count(*) > 3; dsply %char(n); dsply %char(sqlcod);`, art(ROWS())), ['5', '0']);
  assert.deepEqual(run(HEAD + `exec sql select count(*) into :n from art having count(*) > 9; dsply %char(sqlcod);`, art(ROWS())), ['100']);
});

test('SELECT INTO avec GROUP BY : plusieurs groupes = -811, un seul groupe = la ligne', () => {
  assert.deepEqual(run(HEAD + `exec sql select cat, count(*) into :c, :n from art group by cat; dsply %char(sqlcod);`, art(ROWS())), ['-811']);
  assert.deepEqual(run(HEAD + `exec sql select cat, count(*) into :c, :n from art where cat = 'C' group by cat; dsply %trim(c); dsply %char(n);`, art(ROWS())), ['C', '1']);
});

test('erreurs DB2 : colonne hors GROUP BY (-122), HAVING sur colonne non groupée (-119), ORDER BY non groupé (-122), colonne inconnue (-206)', () => {
  const one = statement => run(HEAD + `exec sql ${statement}; dsply %char(sqlcod); dsply sqlstt;`, art(ROWS()));
  assert.deepEqual(one('select cat, qte, count(*) into :c, :q, :n from art group by cat'), ['-122', '42803']);
  assert.deepEqual(one('select * from art group by cat'), ['-122', '42803']);
  assert.deepEqual(one('select cat, count(*) into :c, :n from art group by cat having qte > 1'), ['-119', '42803']);
  assert.deepEqual(one('select cat, count(*) into :c, :n from art where cat = \'C\' group by cat order by qte'), ['-122', '42803']);
  assert.deepEqual(one('select cat, count(*) into :c, :n from art group by zzz'), ['-206', '42703']);
  assert.deepEqual(one('select cat, count(*) into :c, :n from art having count(*) > 1'), ['-122', '42803']);   // HAVING seul = GROUP BY sans colonne
});

test('refus : GROUP BY sur une expression ou un numéro, DISTINCT', () => {
  for (const statement of ['select count(*) into :n from art group by upper(cat)', 'select count(*) into :n from art group by 1',
    'select distinct cat from art group by cat']) {
    assert.throws(() => run(HEAD + `exec sql ${statement};`, art(ROWS())), /pas encore support/i, statement);
  }
});
