const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { parseExpression, parseExpressionAt } = require(path.join(__dirname, '..', 'out', 'sql-engine', 'expression'));
const { tokenize } = require(path.join(__dirname, '..', 'out', 'sql-engine', 'expression-tokens'));

const at = (text, start = 0) => parseExpressionAt(tokenize(text), text, start);

test('parseExpressionAt : s\'arrête au premier jeton qui ne fait pas partie de l\'expression', () => {
  const tokens = tokenize('a + 1 FROM t');
  const { expr, end } = parseExpressionAt(tokens, 'a + 1 FROM t', 0);
  assert.deepEqual(expr, parseExpression('a + 1'));
  assert.equal(tokens[end].value.toUpperCase(), 'FROM');
});

test('parseExpressionAt : départ au milieu du flux, après une virgule', () => {
  const text = 'x, upper(b) || c, y';
  const tokens = tokenize(text);
  const first = parseExpressionAt(tokens, text, 0);
  assert.equal(tokens[first.end].kind, 'comma');
  const second = parseExpressionAt(tokens, text, first.end + 1);
  assert.deepEqual(second.expr, parseExpression('upper(b) || c'));
  assert.equal(tokens[second.end].kind, 'comma');
});

test('parseExpressionAt : une fin de flux est atteinte à la longueur des jetons', () => {
  const { end } = at('a = 1 and b < 2');
  assert.equal(end, tokenize('a = 1 and b < 2').length);
});

test('parseExpression refuse toujours un reste de texte, avec le même message', () => {
  assert.throws(() => parseExpression('a b'), /Expression SQL près de 'b' : a b/);
  assert.throws(() => parseExpression('a +'), /Expression SQL près de fin : a \+/);
});
