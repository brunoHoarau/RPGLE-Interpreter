// Refus et messages d'un SELECT exécuté depuis l'arbre seul (sans repli sur le texte) : mêmes SQLCOD et mêmes libellés que l'ancien chemin
const test = require('node:test');
const assert = require('node:assert/strict');
const { planSelect } = require('../out/sql-engine/select');

const tables = {
  ART: { columns: [{ name: 'CAT', type: 'CHAR(3)' }, { name: 'QTE', type: 'INT(10)' }, { name: 'NAME', type: 'CHAR(10)' }], data: [{ CAT: 'a', QTE: 1, NAME: 'x' }, { CAT: 'b', QTE: 2, NAME: 'y' }] },
  U: { columns: [{ name: 'ID', type: 'INT(10)' }], data: [{ ID: 1 }] },
};
const vars = new Map([['w', 'a']]);
const host = { get: n => vars.get(n.toLowerCase()), set: () => {} };
// Erreur levée par le SELECT : SQLCOD (undefined pour un refus), classe et message
const failure = sql => {
  try {
    planSelect(tables, sql, host);
  } catch (e) {
    return { code: e.sqlCode, refused: e.constructor.name === 'NotSupportedError', message: e.message };
  }
  return assert.fail(`aucune erreur : ${sql}`);
};
const sqlError = (sql, code, message) => {
  const f = failure(sql);
  assert.equal(f.code, code, sql);
  assert.match(f.message, message, sql);
};
const refused = (sql, message) => {
  const f = failure(sql);
  assert.ok(f.refused, sql);
  assert.match(f.message, message, sql);
};

test('SELECT groupé : le message cite l\'expression écrite, sans le qualifieur de la table', () => {
  sqlError('select upper(name), count(*) from art', -122, /^Expression 'upper\(name\)' : colonne ou expression non valide, absente du GROUP BY/);
  sqlError('select upper(a.name), count(*) from art a', -122, /^Expression 'upper\(name\)' :/);
  sqlError('select qte + 1, count(*) from art group by cat', -122, /^Expression 'qte \+ 1' :/);
  sqlError('select cat, count(*) from art group by cat order by qte + 1', -122, /^Expression 'qte \+ 1' :/);
});

test('GROUP BY : terme écrit cité par le refus, agrégat interdit (-120)', () => {
  refused('select count(*) from art group by 1', /^GROUP BY '1' \(seuls des noms de colonnes ou des expressions sont permis\)/);
  refused('select count(*) from art group by cat || :w', /^Variable hôte dans GROUP BY 'cat \|\| :w' \(interdite par Db2 for i\)/);
  sqlError('select count(*) from art group by sum(qte)', -120, /^GROUP BY 'sum\(qte\)' : un agrégat n'est pas permis dans GROUP BY/);
});

test('agrégat : argument écrit cité par les messages (-120, -402) ; plusieurs arguments refusés', () => {
  sqlError('select sum(max(qte)) from art', -120, /^SUM\(max\(qte\)\) : un agrégat ne peut pas contenir un autre agrégat/);
  sqlError(`select sum(cat || 'x') from art`, -402, /^SUM\(cat \|\| 'x'\) : argument non numérique/);
  sqlError('select sum(upper(a.name)) from art a', -402, /^SUM\(UPPER\(NAME\)\) : argument non numérique/);
  sqlError('select sum(*) from art', -104, /^SUM\(\*\) : argument non valide \(seul COUNT accepte \*\)/);
  sqlError('select count(distinct *) from art', -104, /^COUNT\(DISTINCT \*\) : argument non valide/);
  refused('select sum(qte, cat) from art', /^Expression SQL près de ',' : qte, cat : pas encore supporté/);
});

test('MIN et MAX à plusieurs arguments (fonctions scalaires) : refusés, groupés ou non', () => {
  refused('select min(qte, 2) from art', /^Expression SQL près de ',' : qte, 2 : pas encore supporté/);
  refused('select min(qte, 2), count(*) from art', /^Expression SQL près de ',' : qte, 2 : pas encore supporté/);
});

test('mot réservé seul dans la liste, nombre suivi d\'un mot : refusés avec le libellé de la liste', () => {
  refused('select date from art', /^Liste de SELECT 'DATE' : pas encore supporté/);
  refused('select current_user from art', /^Liste de SELECT 'CURRENT_USER' : pas encore supporté/);
  refused('select qte + 2 weeks from art', /^Expression SQL près de 'weeks' : qte \+ 2 weeks : pas encore supporté/);
  refused('select id from u where date = 1', /^Expression SQL près de 'date' :  date = 1 : pas encore supporté/);
});

test('jointures : formes refusées avec leur libellé, corr.* avec alias en erreur de syntaxe', () => {
  refused('select a.cat from art a left exception join u b on 1 = 1', /^LEFT EXCEPTION JOIN : pas encore supporté/);
  refused('select a.cat from (art a join u b on 1 = 1)', /^Clause FROM '\(art a join u b on 1 = 1\)' : pas encore supporté/);
  refused('select a.cat from art a join u b join u c on 1 = 1 on 1 = 1', /^JOIN sans condition ON ni USING/);
  refused('select a.cat from art a, (u b join u c on 1 = 1)', /^Clause FROM ', \(u b join u c on 1 = 1\)' : pas encore supporté/);
  sqlError('select a.* as x from art a join u b on 1 = 1', -104, /^A\.\* n'est pas valable ici/);
});

test('NULL seul dans la liste : refus explicite (ni -1 « colonne inconnue » ni -305), avec ou sans alias', () => {
  refused('select null from art', /^Liste de SELECT 'NULL' : pas encore supporté/);
  refused('select null as n from art', /^Liste de SELECT 'NULL' : pas encore supporté/);
  refused('select qte, null from art', /^Liste de SELECT 'NULL' : pas encore supporté/);
});
