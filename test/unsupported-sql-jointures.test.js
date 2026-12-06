// SQL : jointures et alias non supportés, refusés explicitement (jamais approximés)
const test = require('node:test');
const assert = require('node:assert/strict');
const { run, customersContext } = require('./helpers');

const HEAD = `dcl-s nm char(20);\n`;
function ctx() {
  const c = customersContext();
  c.tables.ORDERS = { columns: [], data: [{ ID: 10, CUSTID: 1, TOTAL: 100 }] };
  return c;
}
const refused = (text, pattern = /pas encore support/i) => assert.throws(() => run(HEAD + `exec sql ${text};`, ctx()), pattern, text);

test('types de jointure non gérés : FULL, NATURAL, EXCEPTION', () => {
  refused(`select c.name into :nm from customers c full join orders o on c.id = o.custid`);
  refused(`select c.name into :nm from customers c full outer join orders o on c.id = o.custid`);
  refused(`select c.name into :nm from customers c natural join orders o`);
  refused(`select c.name into :nm from customers c exception join orders o on c.id = o.custid`);
  refused(`select c.name into :nm from customers c left exception join orders o on c.id = o.custid`);
  refused(`select c.name into :nm from customers c right exception join orders o on c.id = o.custid`);
});

test('JOIN sans ON, USING, ON avec CROSS JOIN', () => {
  refused(`select c.name into :nm from customers c join orders o`, /ON/);
  refused(`select c.name into :nm from customers c left join orders o`, /ON/);
  refused(`select c.name into :nm from customers c join orders o using (id)`, /ON|USING/);
  refused(`select c.name into :nm from customers c cross join orders o on 1 = 1`);
});

test('jointure entre parenthèses, sous-requête dans FROM, schéma devant la table', () => {
  refused(`select c.name into :nm from (customers c join orders o on c.id = o.custid)`);
  refused(`select c.name into :nm from customers c join (select * from orders) o on c.id = o.custid`);
  refused(`select c.name into :nm from customers c join bibli.orders o on c.id = o.custid`);
});

test('SELECT DISTINCT sur une jointure : refus qui ne dévoile pas les noms internes', () => {
  refused(`select distinct c.name into :nm from customers c join orders o on c.id = o.custid`, /DISTINCT/);
});

test('UPDATE et DELETE avec jointure ou alias de table', () => {
  refused(`update customers c set name = 'X' from orders o where c.id = o.custid`);
  refused(`delete from customers c join orders o on c.id = o.custid`);
});

test('les messages d\'erreur citent le nom écrit (alias.COLONNE), jamais un nom interne', () => {
  for (const text of [`select cast(c.name as varchar(10)) into :nm from customers c join orders o on c.id = o.custid`,
    `select c.name into :nm from customers c join orders o on c.id = o.custid where cast(o.total as char(5)) = '1'`]) {
    assert.throws(() => run(HEAD + `exec sql ${text};`, ctx()), (e) => /pas encore support/i.test(e.message) && !/S\d+__/.test(e.message) && /\b[CO]\.[A-Z]+/.test(e.message), text);
  }
});
