const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { parseSelect } = require(path.join(__dirname, '..', 'out', 'sql-engine', 'select-parse'));
const { NotSupportedError } = require(path.join(__dirname, '..', 'out', 'errors'));

const col = name => ({ kind: 'column', name });
const lit = value => (typeof value === 'number' ? { kind: 'literal', value, numText: String(value) } : { kind: 'literal', value });
const bin = (op, left, right) => ({ kind: 'binary', op, left, right });
const table = (name, alias) => (alias ? { kind: 'table', name, alias } : { kind: 'table', name });
const item = (expr, alias) => (alias ? { kind: 'expr', expr, alias } : { kind: 'expr', expr });
const join = (type, left, right, extra) => ({ kind: 'join', type, left, right, ...extra });
const refused = (sql, message) => assert.throws(() => parseSelect(sql), error => {
  assert.ok(error instanceof NotSupportedError, `${sql} : ${error}`);
  if (message) assert.equal(error.message, `${message} : pas encore supporté par l'interpréteur`);
  return true;
});

test('liste, alias avec et sans AS, DISTINCT et ALL', () => {
  assert.deepEqual(parseSelect('select a, b as x, c y from t'), {
    distinct: false, items: [item(col('A')), item(col('B'), 'X'), { ...item(col('C'), 'Y'), noAs: 'c y' }], texts: { items: ['a', 'b', 'c y'] }, from: table('t') });
  assert.equal(parseSelect('select distinct a from t').distinct, true);
  assert.equal(parseSelect('select all a from t').distinct, false);
  assert.deepEqual(parseSelect('select a + 1 total, count(*) from t;').items, [{ ...item(bin('+', col('A'), lit(1)), 'TOTAL'), noAs: 'a + 1 total' }, item({ kind: 'call', name: 'COUNT', args: [], star: true })]);
});

test('* et corr.*', () => {
  assert.deepEqual(parseSelect('select * from t').items, [{ kind: 'star' }]);
  assert.deepEqual(parseSelect('select t.*, a from t').items, [{ kind: 'qualifiedStar', qualifier: 'T' }, item(col('A'))]);
  assert.deepEqual(parseSelect('select *, a from t').items, [{ kind: 'star' }, item(col('A'))]);
});

test('INTO : une ou plusieurs variables, avec indicateur', () => {
  assert.deepEqual(parseSelect('select a into :x from t').into, [{ name: 'x', indicator: undefined }]);
  assert.deepEqual(parseSelect('select a, b into :x :ix, :y indicator :iy from t').into, [{ name: 'x', indicator: 'ix' }, { name: 'y', indicator: 'iy' }]);
  assert.deepEqual(parseSelect('select a into :ds.code from t').into, [{ name: 'ds.code', indicator: undefined }]);
  refused('select a from t into :x', 'INTO après FROM');
  refused("select a into 'x' from t");
});

test('FROM : alias avec et sans AS, schéma', () => {
  assert.deepEqual(parseSelect('select a from t u').from, table('t', 'U'));
  assert.deepEqual(parseSelect('select a from t as u where a = 1').from, table('t', 'U'));
  assert.deepEqual(parseSelect('select a from lib.t').from, table('lib.t'));
  assert.deepEqual(parseSelect('select a from lib/t x').from, table('lib/t', 'X'));
});

test('jointures chaînées : INNER, LEFT [OUTER], RIGHT, FULL, ON et USING', () => {
  const on = (l, r) => ({ on: bin('=', col(l), col(r)) });
  assert.deepEqual(parseSelect('select a from t1 join t2 on t1.k = t2.k').from, join('INNER', table('t1'), table('t2'), on('T1.K', 'T2.K')));
  assert.deepEqual(parseSelect('select a from t1 inner join t2 using (k)').from, join('INNER', table('t1'), table('t2'), { using: ['K'] }));
  const chain = parseSelect('select a from t1 left outer join t2 on a=b right join t3 using (k, l) full join t4 on c=d').from;
  assert.equal(chain.type, 'FULL');
  assert.equal(chain.left.type, 'RIGHT');
  assert.deepEqual(chain.left.using, ['K', 'L']);
  assert.equal(chain.left.left.type, 'LEFT');
  assert.deepEqual(chain.left.left, join('LEFT', table('t1'), table('t2'), on('A', 'B')));
  assert.equal(parseSelect('select a from t1 left join t2 on a=b').from.type, 'LEFT');
});

test('jointures imbriquées : a JOIN b JOIN c ON .. ON .. et parenthèses', () => {
  const nested = parseSelect('select a from t1 join t2 join t3 on x=y on z=w').from;
  assert.deepEqual(nested, join('INNER', table('t1'), join('INNER', table('t2'), table('t3'), { on: bin('=', col('X'), col('Y')) }), { on: bin('=', col('Z'), col('W')) }));
  const paren = parseSelect('select a from t1 left join (t2 join t3 on x=y) on z=w').from;
  assert.equal(paren.right.kind, 'join');
  assert.equal(paren.type, 'LEFT');
});

test('virgule entre tables et CROSS JOIN : jointure croisée', () => {
  assert.deepEqual(parseSelect('select a from t1, t2 b, t3').from,
    join('CROSS', join('CROSS', table('t1'), table('t2', 'B')), table('t3')));
  assert.deepEqual(parseSelect('select a from t1 cross join t2').from, join('CROSS', table('t1'), table('t2')));
});

test('table dérivée avec corrélation et liste de colonnes', () => {
  const stmt = parseSelect('select d.n from (select count(*) as n from t where a > 1) as d');
  assert.equal(stmt.from.kind, 'derived');
  assert.equal(stmt.from.alias, 'D');
  assert.deepEqual(stmt.from.select.items, [item({ kind: 'call', name: 'COUNT', args: [], star: true }, 'N')]);
  assert.deepEqual(stmt.from.select.where, bin('>', col('A'), lit(1)));
  assert.deepEqual(parseSelect('select x from (select a from t) d (x) join u on x = k').from.left.columns, ['X']);
  refused('select x from (select a from t)', 'Table dérivée sans nom de corrélation (obligatoire dans Db2 for i)');
});

test('WHERE, GROUP BY (colonnes, expressions), HAVING', () => {
  const stmt = parseSelect('select a, sum(b) from t where a > 1 and b < 2 group by a, upper(c) having sum(b) > 10');
  assert.equal(stmt.where.op, 'and');
  assert.deepEqual(stmt.groupBy, [col('A'), { kind: 'call', name: 'UPPER', args: [col('C')] }]);
  assert.equal(stmt.having.op, '>');
});

test('ORDER BY : ordinal, alias, expression, ASC / DESC', () => {
  assert.deepEqual(parseSelect('select a, b from t order by 2 desc, a, b + 1 asc, 1').orderBy, [
    { ordinal: 2, descending: true }, { expr: col('A'), descending: false }, { expr: bin('+', col('B'), lit(1)), descending: false }, { ordinal: 1, descending: false }]);
  refused('select a from t order by a nulls first', "ORDER BY 'a nulls first' (NULLS FIRST / NULLS LAST)");
  refused('select a from t order by a desc nulls last', "ORDER BY 'a desc nulls last' (NULLS FIRST / NULLS LAST)");
});

test('FETCH FIRST n ROWS ONLY, ROW, sans nombre', () => {
  assert.equal(parseSelect('select a from t fetch first 3 rows only').fetchFirst, 3);
  assert.equal(parseSelect('select a from t order by a fetch first 1 row only').fetchFirst, 1);
  assert.equal(parseSelect('select a from t fetch first row only').fetchFirst, 1);
  refused('select a from t fetch first 0 rows only', 'FETCH FIRST 0 ROWS ONLY');
  refused('select a from t fetch next 2 rows only', "Clause 'fetch next 2 rows only'");
});

test('fin sans effet : FOR READ ONLY, OPTIMIZE FOR, WITH isolation', () => {
  assert.deepEqual(parseSelect('select a from t for read only optimize for 5 rows with ur').options, ['FOR READ ONLY', 'OPTIMIZE FOR 5 ROWS', 'WITH UR']);
  assert.equal(parseSelect('select a from t').options, undefined);
  refused('select a from t for update', 'FOR UPDATE (mise à jour positionnée)');
  refused('select a from t with xx', "Clause 'with xx'");
});

test('mots-clés dans une chaîne ou comme alias de colonne : pas des clauses', () => {
  const stmt = parseSelect("select 'from' as f, a from t where b = 'where x order by' and c = 'group by'");
  assert.deepEqual(stmt.items[0], item(lit('from'), 'F'));
  assert.equal(stmt.where.op, 'and');
  assert.equal(stmt.groupBy, undefined);
  assert.equal(stmt.orderBy, undefined);
  assert.deepEqual(parseSelect('select a as frm from t').items, [item(col('A'), 'FRM')]);
  refused('select a as "from" from t');   // identifiant entre guillemets : refusé par le découpage en jetons
  assert.throws(() => parseSelect('select a as from from t'), error => error.sqlCode === -104);
});

test('parenthèses imbriquées et sous-requêtes dans les expressions (texte conservé)', () => {
  const stmt = parseSelect('select ((a + (b * 2))) x from t where a in (select k from u where (k > 1)) order by (a)');
  assert.deepEqual(stmt.items[0], { ...item(bin('+', col('A'), bin('*', col('B'), lit(2))), 'X'), noAs: '((a + (b * 2))) x' });
  assert.equal(stmt.where.kind, 'in');
  assert.equal(stmt.where.sub.sql, 'select k from u where (k > 1)');
  assert.deepEqual(stmt.orderBy, [{ expr: col('A'), descending: false }]);
  assert.equal(parseSelect('select a from t where b = 1 and (c)').whereText, 'b = 1 and (c)');
});

test('refus explicites', () => {
  refused('select a', 'SELECT sans FROM');
  refused('select a from t union select a from u', 'UNION');
  refused('select a from t intersect select a from u', 'INTERSECT');
  refused('select a from t except select a from u', 'EXCEPT');
  refused('with x as (select a from t) select a from x', 'WITH (expression de table commune)');
  refused('select a from t natural join u', 'NATURAL JOIN');
  refused('select a from t left u', 'LEFT JOIN');
  refused('select a from t exception join u on a=b', 'EXCEPTION JOIN');
  refused('select a from t join u', 'JOIN sans condition ON ni USING');
  refused('select a from t, lateral (select 1 from u) x', 'LATERAL');
  refused('select a from t group by rollup(a)', 'GROUP BY ROLLUP');
  refused('select a, sum(b) over (partition by a) from t');
  refused('select a from t where a = 1 garbage here', "Clause 'garbage here'");
});

test('colonnes connues : une colonne DATE ou USER n est pas un registre spécial', () => {
  assert.deepEqual(parseSelect('select date from t where user = 1', new Set(['DATE', 'USER'])).items, [item(col('DATE'))]);
  refused('select date from t');   // sans les colonnes connues : DATE seul n'est pas une colonne
});

test('erreur de syntaxe : SqlError -104, pas une erreur technique', () => {
  assert.throws(() => parseSelect('select from t'), error => error.sqlCode === -104);
  assert.throws(() => parseSelect('select a from'), error => error.sqlCode === -104);
  assert.throws(() => parseSelect('update t set a = 1'), error => error.sqlCode === -104);
});
