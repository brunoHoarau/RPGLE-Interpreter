// SELECT groupé sur une seule table exécuté depuis l'arbre de l'instruction (group-tree.ts) : ce que le découpage de texte gérait mal
const test = require('node:test');
const assert = require('node:assert/strict');
const { run } = require('./helpers');

const ctx = () => ({ programs: {}, tables: { VENTE: {
  columns: [{ name: 'CAT', type: 'CHAR(3)' }, { name: 'QTE', type: 'INT(10)' }, { name: 'PRIX', type: 'DECIMAL(7,2)' }, { name: 'D', type: 'date' }],
  data: [
    { CAT: 'b', QTE: 2, PRIX: 0.1, D: '2024-03-15' }, { CAT: 'a', QTE: 1, PRIX: 0.2, D: '2024-12-31' },
    { CAT: 'a', QTE: 2, PRIX: null, D: '2025-01-01' }, { CAT: 'b', QTE: 2, PRIX: 0.1, D: '2024-06-01' }, { CAT: 'c', QTE: 5, PRIX: 1.5, D: '2024-01-01' },
  ] } } });
const HEAD = `dcl-s c char(3);\ndcl-s w char(30);\ndcl-s n int(10);\ndcl-s m int(10);\ndcl-s t packed(11:2);\ndcl-s d date;\n`;
const sql = (body, show = '') => run(HEAD + `exec sql ${body};\n${show ? show + ';' : ''}\ndsply %char(sqlcod);`, ctx());

test('mot-clé dans un littéral de la liste groupée : pas une clause', () => {
  assert.deepEqual(sql(`select 'from where group by' as w, count(*) as n into :w, :n from vente where cat = 'a' group by cat`, 'dsply %trim(w); dsply %char(n)'), ['from where group by', '2', '0']);
  assert.deepEqual(sql(`select 'order by x', count(*) into :w, :n from vente group by cat having count(*) > 1 and cat = 'b'`, 'dsply %trim(w); dsply %char(n)'), ['order by x', '2', '0']);
});

test('alias sans AS sur un agrégat ou une expression de la liste groupée', () => {
  assert.deepEqual(sql(`select count(*) nb, sum(qte) total into :n, :m from vente where cat = 'a' group by cat`, 'dsply %char(n); dsply %char(m)'), ['2', '3', '0']);
  assert.deepEqual(sql(`select cat, count(*) as nb into :c, :n from vente group by cat order by nb`), ['-206']);   // alias dans ORDER BY d'un groupe : refusé comme avant
});

test('agrégats imbriqués dans une expression, DISTINCT et * dans les agrégats', () => {
  assert.deepEqual(sql(`select sum(qte) * 10 + count(*) into :n from vente where cat = 'a'`, 'dsply %char(n)'), ['32', '0']);
  assert.deepEqual(sql(`select count(distinct qte) + count(*) * 2 into :n from vente`, 'dsply %char(n)'), ['13', '0']);
  assert.deepEqual(sql(`select ((sum(qte) + (count(*) * 2))) as r into :n from vente where cat = 'a' group by cat`, 'dsply %char(n)'), ['7', '0']);
  assert.deepEqual(sql(`select sum(qte * 2), count(distinct cat) into :n, :m from vente`, 'dsply %char(n); dsply %char(m)'), ['24', '3', '0']);
});

test('expression de GROUP BY réutilisée dans la liste, HAVING et ORDER BY', () => {
  assert.deepEqual(sql(`select upper(cat) as u, count(*) as k into :c, :n from vente group by upper(cat) having upper(cat) <> 'A' order by upper(cat) desc fetch first 1 row only`, 'dsply %trim(c); dsply %char(n)'), ['C', '1', '0']);
  assert.deepEqual(sql(`select qte + 1, count(*) into :n, :m from vente group by qte + 1 order by qte + 1 desc fetch first 1 row only`, 'dsply %char(n); dsply %char(m)'), ['6', '1', '0']);
  assert.deepEqual(sql(`select cat, count(*) into :c, :n from vente group by upper(cat)`, 'dsply sqlstt'), ['42803', '-122']);
});

test('HAVING : alias de la liste inconnu (comme avant), colonne hors GROUP BY -119', () => {
  assert.deepEqual(sql(`select cat, count(*) as k into :c, :n from vente group by cat having k > 1`), ['-1']);
  assert.deepEqual(sql(`select cat, count(*) into :c, :n from vente group by cat having qte > 1`, 'dsply sqlstt'), ['42803', '-119']);
  assert.deepEqual(sql(`select count(*) into :n from vente having sum(qte) > 5`, 'dsply %char(n)'), ['5', '0']);
});

test('agrégat sur colonne date typée dans une expression', () => {
  assert.deepEqual(sql(`select max(d) + 1 day into :d from vente`, 'dsply %char(d)'), ['2025-01-02', '0']);
  assert.deepEqual(sql(`select max(d) - min(d) into :n from vente`, 'dsply %char(n)'), ['10000', '0']);
  assert.deepEqual(sql(`select year(max(d)) y, count(*) into :n, :m from vente group by cat having max(d) > date('2024-12-01')`, 'dsply %char(n); dsply %char(m)'), ['2025', '2', '0']);
});

test('colonne qualifiée par l\'alias de table dans une liste groupée', () => {
  assert.deepEqual(sql(`select v.cat, sum(v.qte) as s into :c, :n from vente v where v.cat = 'b' group by v.cat order by v.cat`, 'dsply %trim(c); dsply %char(n)'), ['b', '4', '0']);
  assert.deepEqual(sql(`select x.cat, count(*) into :c, :n from vente v group by x.cat`), ['-206']);
});

test('erreurs conservées : -122 liste, -120 GROUP BY, -402 SUM de texte, -125 ordinal', () => {
  assert.deepEqual(sql(`select cat, count(*) into :c, :n from vente`), ['-122']);
  assert.deepEqual(sql(`select count(*) into :n from vente group by count(*)`), ['-120']);
  assert.deepEqual(sql(`select sum(cat) into :n from vente`), ['-402']);
  assert.deepEqual(sql(`select cat, count(*) into :c, :n from vente group by cat order by 3`), ['-125']);
});
