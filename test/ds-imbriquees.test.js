// DS imbriquées : sous-zone LIKEDS(modèle) et DCL-DS ... END-DS dans une DS qualifiée (réf. ILE RPG : Free-Form Subfield Definition, nested data structure subfield)
const test = require('node:test');
const assert = require('node:assert/strict');
const { run, parse } = require('./helpers');
const NOT_SUPPORTED = /pas encore support/i;

const TPL = `
dcl-ds tpl qualified;
  a char(2);
  n packed(3:0);
end-ds;
`;

test('sous-zone LIKEDS : accès qualifié par le parent, affectation et lecture', () => {
  assert.deepEqual(run(`${TPL}
dcl-ds o qualified;
  x char(1);
  inner likeds(tpl);
end-ds;
o.x = 'k';
o.inner.a = 'zz';
o.inner.n = 5;
o.inner.n += 2;
dsply o.inner.a;
dsply %char(o.inner.n);
dsply o.x;
`), ['zz', '7', 'k']);
});

test('sous-zone DCL-DS ... END-DS, sur deux niveaux, subfield après le groupe', () => {
  assert.deepEqual(run(`
dcl-ds person qualified;
  name varchar(25);
  dcl-ds address;
    num int(5);
    street varchar(25);
    dcl-ds geo;
      lat packed(5:2);
    end-ds geo;
  end-ds address;
  age int(5);
end-ds person;
person.name = 'Ann';
person.address.street = 'Elm Ave.';
person.address.num = 12;
person.address.geo.lat = 48.85;
person.age = 30;
dsply person.address.street;
dsply %char(person.address.num + person.age);
dsply %char(person.address.geo.lat);
`), ['Elm Ave.', '42', '48.85']);
});

test('deux sous-zones du même modèle sont indépendantes ; INZ(*LIKEDS) du parent n\'est pas requis', () => {
  assert.deepEqual(run(`${TPL}
dcl-ds o qualified;
  p1 likeds(tpl);
  p2 likeds(tpl);
end-ds;
o.p1.a = 'AA';
o.p2.a = 'BB';
dsply o.p1.a;
dsply o.p2.a;
`), ['AA', 'BB']);
});

test('LIKEDS d\'une DS qui contient une sous-zone imbriquée : les sous-zones suivent', () => {
  assert.deepEqual(run(`${TPL}
dcl-ds o qualified;
  inner likeds(tpl);
end-ds;
dcl-ds q likeds(o);
q.inner.a = 'QQ';
dsply q.inner.a;
`), ['QQ']);
});

test('DS imbriquée dans un tampon BASED : octets des sous-zones à la suite', () => {
  assert.deepEqual(run(`${TPL}
dcl-s p pointer;
dcl-ds o qualified based(p);
  x char(1);
  inner likeds(tpl);
end-ds;
dcl-s raw char(5) based(p);
p = %alloc(%size(o));
dsply %char(%size(o));
o.x = 'k';
o.inner.a = 'zz';
o.inner.n = 12;
dsply %subst(raw : 1 : 3);
`), ['5', 'kzz']);
});

test('refus : parent non qualifié, DIM sur la sous-zone, mot-clé après LIKEDS, LIKEDS inconnu', () => {
  assert.throws(() => parse(`${TPL}\ndcl-ds o;\n  inner likeds(tpl);\nend-ds;`), /QUALIFIED|qualifi/i);
  assert.throws(() => parse(`${TPL}\ndcl-ds o qualified;\n  inner likeds(tpl) dim(3);\nend-ds;`), NOT_SUPPORTED);
  assert.throws(() => parse(`dcl-ds o qualified;\n  dcl-ds g dim(3);\n    a char(1);\n  end-ds g;\nend-ds;`), NOT_SUPPORTED);
  assert.throws(() => parse(`dcl-ds o qualified;\n  inner likeds(absent);\nend-ds;`), /absent|déclarée/i);
});

test('le groupe imbriqué entier comme opérande est refusé (CLEAR, DSPLY, %SIZE) ; CLEAR du parent remet les sous-zones à blanc', () => {
  const head = `${TPL}\ndcl-ds o qualified;\n  inner likeds(tpl);\nend-ds;\n`;
  for (const body of ['clear o.inner;', 'dsply o.inner;', 'dsply %size(o.inner);']) {
    assert.throws(() => parse(head + body), NOT_SUPPORTED, body);
  }
  assert.deepEqual(run(`${head}o.inner.a = 'x';\no.inner.n = 9;\nclear o;\ndsply %char(o.inner.n);\n`), ['0']);
});

test('DS TEMPLATE : sert de modèle à LIKEDS (sous-zone ou DS) et à %SIZE ; usage comme variable refusé', () => {
  const tpl = 'dcl-ds tpl qualified template;\n  a char(2);\n  n packed(3:0);\nend-ds;\n';
  assert.deepEqual(run(`${tpl}dcl-ds o qualified;\n  inner likeds(tpl);\nend-ds;\ndcl-ds t likeds(tpl);\nt.a = 'ok';\no.inner.a = 'in';\ndsply t.a;\ndsply o.inner.a;\ndsply %char(%size(tpl));\n`), ['ok', 'in', '4']);
  assert.throws(() => parse(`${tpl}tpl.a = 'x';`), /TEMPLATE/);
  assert.throws(() => parse(`${tpl}dsply tpl.a;`), /TEMPLATE/);
  assert.throws(() => parse(`${tpl}clear tpl;`), /TEMPLATE/);
});
