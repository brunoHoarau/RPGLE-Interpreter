const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { parseExpression } = require(path.join(__dirname, '..', 'out', 'sql-engine', 'expression'));

const lit = value => (typeof value === 'number' ? { kind: 'literal', value, numText: String(value) } : { kind: 'literal', value });
const col = name => ({ kind: 'column', name });
const bin = (op, left, right) => ({ kind: 'binary', op, left, right });

test('littéraux : nombre, chaîne avec apostrophe doublée, NULL', () => {
  assert.deepEqual(parseExpression('42'), lit(42));
  assert.deepEqual(parseExpression("'L''été'"), lit("L'été"));
  assert.deepEqual(parseExpression('null'), lit(null));
});

test('colonne en majuscules et variable hôte', () => {
  assert.deepEqual(parseExpression('name'), col('NAME'));
  assert.deepEqual(parseExpression(':ds.code'), { kind: 'host', name: 'ds.code' });
});

test('précédence : * avant +, associativité à gauche', () => {
  assert.deepEqual(parseExpression('1 + 2 * 3'), bin('+', lit(1), bin('*', lit(2), lit(3))));
  assert.deepEqual(parseExpression('10 - 4 - 3'), bin('-', bin('-', lit(10), lit(4)), lit(3)));
});

test('|| a la même précédence que + et -, de gauche à droite', () => {
  assert.deepEqual(parseExpression("a || 'x' || b"), bin('||', bin('||', col('A'), lit('x')), col('B')));
  assert.deepEqual(parseExpression("1 + 2 || 3"), bin('||', bin('+', lit(1), lit(2)), lit(3)));
});

test('signe unaire et parenthèses', () => {
  assert.deepEqual(parseExpression('-a'), { kind: 'unary', op: '-', operand: col('A') });
  assert.deepEqual(parseExpression('2 * (1 + 3)'), bin('*', lit(2), bin('+', lit(1), lit(3))));
  assert.deepEqual(parseExpression('- 5 - 2'), bin('-', { kind: 'unary', op: '-', operand: lit(5) }, lit(2)));
});

test('appel de fonction : arguments, sans argument, imbriqué', () => {
  assert.deepEqual(parseExpression("substr(name, 1, 3)"), { kind: 'call', name: 'SUBSTR', args: [col('NAME'), lit(1), lit(3)] });
  assert.deepEqual(parseExpression('upper(trim(name))'), { kind: 'call', name: 'UPPER', args: [{ kind: 'call', name: 'TRIM', args: [col('NAME')] }] });
});

test('comparaisons et IS [NOT] NULL', () => {
  assert.deepEqual(parseExpression('a + 1 >= b'), bin('>=', bin('+', col('A'), lit(1)), col('B')));
  assert.deepEqual(parseExpression('a is null'), { kind: 'isNull', operand: col('A'), negated: false });
  assert.deepEqual(parseExpression('a is not null'), { kind: 'isNull', operand: col('A'), negated: true });
});

test('LIKE, IN et BETWEEN, avec NOT', () => {
  assert.deepEqual(parseExpression("name not like 'D%' escape '!'"),
    { kind: 'like', operand: col('NAME'), pattern: lit('D%'), escape: lit('!'), negated: true });
  assert.deepEqual(parseExpression('a in (1, 2)'), { kind: 'in', operand: col('A'), list: [lit(1), lit(2)], negated: false });
  assert.deepEqual(parseExpression('a between 1 and b + 1'),
    { kind: 'between', operand: col('A'), low: lit(1), high: bin('+', col('B'), lit(1)), negated: false });
});

test('logique : NOT, puis AND, puis OR ; AND de BETWEEN non confondu', () => {
  assert.deepEqual(parseExpression('a = 1 or b = 2 and not c = 3'),
    bin('or', bin('=', col('A'), lit(1)), bin('and', bin('=', col('B'), lit(2)), { kind: 'not', operand: bin('=', col('C'), lit(3)) })));
  assert.deepEqual(parseExpression('a between 1 and 2 and b = 1').kind, 'binary');
});

test('TRIM avec BOTH/LEADING/TRAILING, caractère et FROM', () => {
  assert.deepEqual(parseExpression('trim(name)'), { kind: 'call', name: 'TRIM', args: [col('NAME')] });
  assert.deepEqual(parseExpression("trim(leading '0' from code)"),
    { kind: 'call', name: 'TRIM', args: [col('CODE')], trimMode: 'LEADING', trimChar: lit('0') });
  assert.deepEqual(parseExpression('trim(trailing from code)'),
    { kind: 'call', name: 'TRIM', args: [col('CODE')], trimMode: 'TRAILING' });
});

test('sous-requêtes : texte conservé, non évalué', () => {
  assert.deepEqual(parseExpression('(select 1 from t)'), { kind: 'subquery', sub: { sql: 'select 1 from t' } });
  assert.deepEqual(parseExpression('exists (select 1 from t where (a = 1))'), { kind: 'exists', sub: { sql: 'select 1 from t where (a = 1)' } });
  assert.deepEqual(parseExpression('a not in (select b from t)'), { kind: 'in', operand: col('A'), list: [], negated: true, sub: { sql: 'select b from t' } });
  assert.deepEqual(parseExpression('a >= all (select b from t)'), { kind: 'quantified', op: '>=', quant: 'ALL', left: col('A'), sub: { sql: 'select b from t' } });
  assert.deepEqual(parseExpression('a = some (select b from t)').quant, 'ANY');
});

test('constructions non supportées refusées explicitement', () => {
  assert.throws(() => parseExpression('current user'), /pas encore supporté/);
  assert.throws(() => parseExpression('a +'), /près de fin/);
  assert.throws(() => parseExpression('a b'), /près de 'b'/);
  assert.throws(() => parseExpression("'abc"), /non terminée/);
  assert.throws(() => parseExpression('a ? b'), /Caractère '\?'/);
});
