// DATA-INTO : analyseur JSON intégré (YAJLINTO, *JSON) vers variable, DS, tableau de scalaires ou de DS
const test = require('node:test');
const assert = require('node:assert/strict');
const { run, parse } = require('./helpers');
const NOT_SUPPORTED = /pas encore support/i;

const P = `%parser('YAJLINTO')`;

test('scalaire : valeur à la racine, puis avec path', () => {
  assert.deepEqual(run(`
dcl-s n packed(5:0);
dcl-s t char(10);
data-into n %data('42') ${P};
dsply n;
data-into t %data('{"a":{"b":"hello"}}' : 'path=a/b') ${P};
dsply t;
`), ['42', 'hello']);
});

test('DS : sous-zones char, numériques, indicateur, date', () => {
  assert.deepEqual(run(`
dcl-ds rec qualified;
  id int(10);
  name char(10);
  price packed(7:2);
  ok ind;
  born date;
end-ds;
data-into rec %data('{"id": 7, "name": "Bob", "price": 12.5, "ok": true, "born": "2024-02-29"}') ${P};
dsply rec.id;
dsply rec.name;
dsply rec.price;
dsply rec.ok;
dsply %char(rec.born);
`), ['7', 'Bob', '12.5', 'true', '2024-02-29']);
});

test('DS non qualifiée, ordre des clés indifférent, document dans une variable', () => {
  assert.deepEqual(run(`
dcl-ds rec;
  id int(10);
  name char(10);
end-ds;
dcl-s json varchar(200);
json = '{"name": "Al", "id": 3}';
data-into rec %data(json) ${P};
dsply id;
dsply name;
`), ['3', 'Al']);
});

test('casse des noms : lower par défaut, case=any pour une casse mixte', () => {
  const decl = `dcl-ds rec qualified; id int(10); name char(10); end-ds;`;
  assert.throws(() => run(`${decl} data-into rec %data('{"ID": 1, "Name": "x"}') ${P};`), /356/);
  assert.deepEqual(run(`${decl} data-into rec %data('{"ID": 1, "Name": "x"}' : 'case=any') ${P}; dsply rec.id; dsply rec.name;`), ['1', 'x']);
  assert.deepEqual(run(`${decl} data-into rec %data('{"ID": 1, "NAME": "x"}' : 'case=upper') ${P}; dsply rec.name;`), ['x']);
});

test('allowmissing : clé absente, 356 par défaut ; sous-zone inchangée avec yes', () => {
  const decl = `dcl-ds rec qualified; id int(10) inz(9); name char(10) inz('avant'); end-ds;`;
  assert.throws(() => run(`${decl} data-into rec %data('{"id": 1}') ${P};`), /356/);
  assert.deepEqual(run(`${decl} data-into rec %data('{"id": 1}' : 'allowmissing=yes') ${P}; dsply rec.id; dsply rec.name;`), ['1', 'avant']);
});

test('allowextra : clé en trop, 356 par défaut ; ignorée avec yes', () => {
  const decl = `dcl-ds rec qualified; id int(10); end-ds;`;
  assert.throws(() => run(`${decl} data-into rec %data('{"id": 1, "x": 2}') ${P};`), /356/);
  assert.deepEqual(run(`${decl} data-into rec %data('{"id": 1, "x": 2}' : 'allowextra=yes') ${P}; dsply rec.id;`), ['1']);
});

test('tableau de scalaires : racine ou path ; moins d\'éléments permis, trop : allowextra', () => {
  assert.deepEqual(run(`
dcl-s a char(5) dim(3);
data-into a %data('["x", "y"]') ${P};
dsply a(1);
dsply a(2);
data-into a %data('{"list": ["p", "q", "r"]}' : 'path=list') ${P};
dsply a(3);
`), ['x', 'y', 'r']);
  assert.throws(() => run(`dcl-s a char(5) dim(2); data-into a %data('["a","b","c"]') ${P};`), /356/);
  assert.deepEqual(run(`dcl-s a char(5) dim(2); data-into a %data('["a","b","c"]' : 'allowextra=yes') ${P}; dsply a(2);`), ['b']);
});

test('tableau de DS avec path', () => {
  assert.deepEqual(run(`
dcl-ds item qualified dim(3);
  code char(3);
  qty int(10);
end-ds;
data-into item %data('{"order": {"items": [{"code": "A1", "qty": 2}, {"code": "B2", "qty": 5}]}}' : 'path=order/items') ${P};
dsply item(1).code;
dsply item(2).qty;
`), ['A1', '5']);
});

test('conversions : nombre en texte, décimales tronquées, null, texte trop long', () => {
  assert.deepEqual(run(`dcl-s n packed(5:2); data-into n %data('"12.345"') ${P}; dsply n;`), ['12.34']);
  assert.deepEqual(run(`dcl-s t char(4) inz('zzzz'); data-into t %data('null') ${P}; dsply '[' + t + ']';`), ['[    ]']);
  assert.throws(() => run(`dcl-s t char(3); data-into t %data('"abcdef"') ${P};`), /356/);
  assert.throws(() => run(`dcl-s n int(10); data-into n %data('"abc"') ${P};`), /356/);
  assert.throws(() => run(`dcl-s n int(10); data-into n %data('{"a": 1}') ${P};`), /356/);
});

test('trim : espaces de tête et de queue supprimés par défaut', () => {
  assert.deepEqual(run(`dcl-s t varchar(20); data-into t %data('"  a   b  "') ${P}; dsply '[' + t + ']';`), ['[a b]']);
  assert.deepEqual(run(`dcl-s t varchar(20); data-into t %data('"  a   b  "' : 'trim=none') ${P}; dsply '[' + t + ']';`), ['[  a   b  ]']);
});

test('statuts : JSON invalide 357, analyseur inconnu 355, option invalide 352 ; (E)', () => {
  assert.throws(() => run(`dcl-s n int(10); data-into n %data('{') ${P};`), /357/);
  assert.throws(() => run(`dcl-s n int(10); data-into n %data('1') %parser('MYPARSER');`), /355/);
  assert.throws(() => run(`dcl-s n int(10); data-into n %data('1' : 'bidon=yes') ${P};`), /352/);
  assert.throws(() => run(`dcl-s n int(10); data-into n %data('1' : 'allowextra=ok') ${P};`), /352/);
  assert.deepEqual(run(`
dcl-s n int(10);
data-into(e) n %data('{') ${P};
dsply %error;
dsply %status;
data-into(e) n %data('5') ${P};
dsply %error;
dsply n;
`), ['true', '357', 'false', '5']);
});

test('noms d\'analyseur : bibliothèque ignorée, *JSON, casse', () => {
  assert.deepEqual(run(`dcl-s n int(10); data-into n %data('1') %parser('YAJL/YAJLINTO'); dsply n;`), ['1']);
  assert.deepEqual(run(`dcl-s n int(10); data-into n %data('2') %parser('*JSON'); dsply n;`), ['2']);
  assert.deepEqual(run(`dcl-s n int(10); data-into n %data('3') %parser('yajlinto'); dsply n;`), ['3']);
});

test('refus explicites', () => {
  assert.throws(() => parse(`dcl-s n int(10); data-into %handler(h : n) %data('1') ${P};`), NOT_SUPPORTED);
  assert.throws(() => parse(`dcl-s n int(10); data-into(h) n %data('1') ${P};`), NOT_SUPPORTED);
  assert.throws(() => parse(`dcl-s n int(10); data-into n %data('1') %parser('YAJLINTO' : '{}');`), NOT_SUPPORTED);
  assert.throws(() => run(`dcl-s n int(10); data-into n %data('1' : 'doc=file') ${P};`), NOT_SUPPORTED);
  assert.throws(() => run(`dcl-s n int(10); data-into n %data('1' : 'countprefix=c_') ${P};`), NOT_SUPPORTED);
  assert.throws(() => run(`dcl-s n int(10); data-into n %data('1' : 'case=convert') ${P};`), NOT_SUPPORTED);
  assert.throws(() => parse(`dcl-s a int(10) dim(3); data-into a(1) %data('1') ${P};`), NOT_SUPPORTED);
  assert.throws(() => parse(`dcl-s n int(10); data-into n ${P};`), /%DATA/);
  assert.throws(() => parse(`dcl-s n int(10); data-into n %data('1');`), /%PARSER/);
});

test('path : sensible à la casse sans option case (doc IBM), normalisé avec case', () => {
  const src = (opts) => `
dcl-s t char(10);
data-into(e) t %data('{"Info":{"t":"ok"}}' : '${opts}') ${P};
dsply %status;
dsply t;
`;
  assert.deepEqual(run(src('path=Info/t')), ['0', 'ok']);
  assert.deepEqual(run(src('path=info/t')), ['356', '']);
  assert.deepEqual(run(src('case=any path=info/t')), ['0', 'ok']);
});
