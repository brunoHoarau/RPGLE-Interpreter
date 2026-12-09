// SQL DB2 for i : fonctions d'agrégat sans GROUP BY (COUNT, SUM, AVG, MIN, MAX)
const test = require('node:test');
const assert = require('node:assert/strict');
const { run, customersContext } = require('./helpers');

const HEAD = `dcl-s n int(10);\ndcl-s t packed(11:2);\ndcl-s t2 packed(11:2);\ndcl-s s char(20);\n`;
const sql = (statement, post = '', ctx = customersContext()) => run(HEAD + `exec sql ${statement};\n${post}`, ctx);

// Table à types déclarés : QTE INT, PRIX DECIMAL(7,2), LIB CHAR(10)
const typed = rows => ({ programs: {}, tables: { ART: { columns: [{ name: 'QTE', type: 'INT' }, { name: 'PRIX', type: 'DECIMAL(7,2)' }, { name: 'LIB', type: 'CHAR(10)' }], data: rows } } });
const ROWS = () => [{ QTE: 1, PRIX: 0.1, LIB: 'b' }, { QTE: 2, PRIX: 0.2, LIB: 'A' }, { QTE: 2, PRIX: null, LIB: null }];

test('COUNT(*) et COUNT(colonne) : toutes les lignes, ou les valeurs non NULL', () => {
  assert.deepEqual(sql('select count(*) into :n from customers', 'dsply %char(n); dsply %char(sqlcod);'), ['3', '0']);
  assert.deepEqual(run(HEAD + `exec sql select count(*), count(prix) into :n, :t from art; dsply %char(n); dsply %char(t);`, typed(ROWS())), ['3', '2.00']);
  assert.deepEqual(sql('select count(*) into :n from customers where id > 1', 'dsply %char(n);'), ['2']);
});

test('SUM exact en décimal (pas d\'erreur de virgule flottante), MIN et MAX numériques et texte EBCDIC', () => {
  assert.deepEqual(sql('select sum(balance) into :t from customers', 'dsply %char(t);'), ['2621.25']);
  assert.deepEqual(run(HEAD + `exec sql select sum(prix) into :t from art; dsply %char(t);`, typed(ROWS())), ['.30']);
  assert.deepEqual(sql('select min(balance), max(balance) into :t, :t2 from customers', 'dsply %char(t); dsply %char(t2);'), ['230.00', '1500.50']);
  assert.deepEqual(sql('select min(name) into :s from customers', 'dsply %trim(s);'), ['Bernard']);
  assert.deepEqual(sql('select max(name) into :s from customers', 'dsply %trim(s);'), ['Martin']);
  assert.deepEqual(run(HEAD + `exec sql select min(lib) into :s from art; dsply %trim(s);`, typed(ROWS())), ['b']);   // EBCDIC : minuscule avant majuscule
});

test('AVG d\'une colonne entière : résultat entier, tronqué vers zéro (types déclarés)', () => {
  assert.deepEqual(run(HEAD + `exec sql select avg(qte) into :n from art; dsply %char(n);`, typed(ROWS())), ['1']);   // 5 / 3
  const negatives = typed([{ QTE: -1, PRIX: 0, LIB: 'x' }, { QTE: -2, PRIX: 0, LIB: 'x' }, { QTE: -2, PRIX: 0, LIB: 'x' }]);
  assert.deepEqual(run(HEAD + `exec sql select avg(qte) into :n from art; dsply %char(n);`, negatives), ['-1']);   // -5 / 3
});

test('AVG sur DECIMAL(p,s), p <= 31 : DECIMAL(31, 31-p+s), quotient tronqué (pas arrondi) à la cible', () => {
  const rows = typed([{ QTE: 1, PRIX: 1, LIB: 'x' }, { QTE: 1, PRIX: 2, LIB: 'x' }, { QTE: 1, PRIX: 2, LIB: 'x' }, { QTE: 1, PRIX: null, LIB: 'x' }]);
  const head = HEAD + 'dcl-s q packed(11:4);\n';
  assert.deepEqual(run(head + `exec sql select avg(prix), avg(prix) into :t, :q from art; dsply %char(t); dsply %char(q);`, rows), ['1.66', '1.6666']);   // 5 / 3 : 1.666... tronqué
  assert.deepEqual(run(head + `exec sql select avg(prix) into :t from art where qte > 5; dsply %char(sqlcod);`, rows), ['-305']);   // ensemble vide : NULL sans indicateur
  const neg = typed([{ QTE: 1, PRIX: -1, LIB: 'x' }, { QTE: 1, PRIX: -2, LIB: 'x' }, { QTE: 1, PRIX: -2, LIB: 'x' }]);
  assert.deepEqual(run(head + `exec sql select avg(prix) into :t from art; dsply %char(t);`, neg), ['-1.66']);   // troncature vers zéro
});

test('AVG sur DECIMAL de plus de 31 chiffres (mp = 63) : échelle min(31, 63-p+s) ; colonne sans type déclaré : refus', () => {
  const big = { programs: {}, tables: { ART: { columns: [{ name: 'PRIX', type: 'DECIMAL(40,4)' }], data: [{ PRIX: 1 }, { PRIX: 2 }, { PRIX: 2 }] } } };
  assert.deepEqual(run(HEAD + 'dcl-s q packed(11:4);\n' + `exec sql select avg(prix) into :q from art; dsply %char(q);`, big), ['1.6666']);
  assert.throws(() => sql('select avg(balance) into :t from customers'), /AVG.*BALANCE.*type.*pas encore support/i);
});

test('ensemble vide : COUNT vaut 0 (SQLCOD 0), les autres agrégats sont NULL : -305 sans indicateur', () => {
  assert.deepEqual(sql('select count(*) into :n from customers where id > 99', 'dsply %char(n); dsply %char(sqlcod);'), ['0', '0']);
  assert.deepEqual(sql('select sum(balance) into :t from customers where id > 99', 'dsply %char(sqlcod); dsply sqlstt;'), ['-305', '22002']);
  assert.deepEqual(sql('select max(name) into :s from customers where id > 99', 'dsply %char(sqlcod);'), ['-305']);
});

test('NULL ignorés par SUM, MIN, MAX ; tout NULL = NULL', () => {
  assert.deepEqual(run(HEAD + `exec sql select sum(prix) into :t from art where qte = 1; dsply %char(t);`, typed(ROWS())), ['.10']);
  assert.deepEqual(run(HEAD + `exec sql select max(prix) into :t from art where qte = 2; dsply %char(t);`, typed(ROWS())), ['.20']);
  assert.deepEqual(run(HEAD + `exec sql select sum(prix) into :t from art where lib is null; dsply %char(sqlcod);`, typed(ROWS())), ['-305']);
});

test('agrégats dans un curseur : une seule ligne', () => {
  const prog = HEAD + `exec sql declare c1 cursor for select count(*), max(balance) from customers;
exec sql open c1;
exec sql fetch c1 into :n, :t; dsply %char(n); dsply %char(t);
exec sql fetch c1 into :n, :t; dsply %char(sqlcod);`;
  assert.deepEqual(run(prog, customersContext()), ['3', '1500.50', '100']);
});

test('erreurs SQL : colonne inconnue (-206), SUM d\'un texte (-402), colonne avec agrégat sans GROUP BY (-122)', () => {
  assert.deepEqual(sql('select sum(zzz) into :t from customers', 'dsply %char(sqlcod);'), ['-206']);
  assert.deepEqual(sql('select sum(name) into :t from customers', 'dsply %char(sqlcod);'), ['-402']);
  assert.deepEqual(sql('select name, count(*) into :s, :n from customers', 'dsply %char(sqlcod); dsply sqlstt;'), ['-122', '42803']);
});

test('ORDER BY avec un agrégat et sans GROUP BY : une seule ligne, tri sans effet ; une colonne non groupée = -122', () => {
  assert.deepEqual(sql('select count(*) into :n from customers order by 1', 'dsply %char(n);'), ['3']);
  assert.deepEqual(sql('select count(*) into :n from customers order by name', 'dsply %char(sqlcod);'), ['-122']);
});

test('refus : DISTINCT, expression en argument, SUM(*)', () => {
  for (const statement of ['select count(distinct city) into :n from customers', 'select sum(balance + 1) into :t from customers',
    'select cast(name as varchar(10)) into :s from customers']) {
    assert.throws(() => sql(statement), /pas encore support/i, statement);
  }
  assert.deepEqual(sql('select sum(*) into :t from customers', 'dsply %char(sqlcod);'), ['-104']);
});
