// DS texte : une DS dont toutes les sous-zones sont CHAR est un tampon d'octets, ses sous-zones des vues
const test = require('node:test');
const assert = require('node:assert/strict');
const { Runtime } = require('../out/runtime');
const { textDsOf } = require('../out/ds-text');

const CHAR = length => ({ type: 'DataType', typeName: 'char', length });
const field = (name, length, value = '', start) => ({ name, type: CHAR(length), value: value.padEnd(length, ' '), inz: value !== '', ...(start ? { start } : {}) });

function declare(fields, qualified = true, link = {}, name = 'a') {
  const runtime = new Runtime();
  runtime.declareDataStructure(name, fields, qualified, link);
  return runtime;
}

test('DS texte : écrire une sous-zone modifie ses octets et seulement ceux-là', () => {
  const rt = declare([field('x', 4), field('y', 3)]);
  const ds = textDsOf(rt.getVariable('a'));
  assert.equal(ds.length, 7);
  assert.equal(ds.text(), '       ');
  rt.setField('a', 'x', 'AB');
  rt.setField('a', 'y', 'XYZ');
  assert.equal(ds.text(), 'AB  XYZ');
  rt.setField('a', 'x', 'Q');
  assert.equal(ds.text(), 'Q   XYZ');
  assert.equal(rt.getField('a', 'y'), 'XYZ');
});

test('DS texte : setText complète de blancs à droite ou tronque, les sous-zones suivent', () => {
  const rt = declare([field('x', 4), field('y', 3)]);
  const ds = textDsOf(rt.getVariable('a'));
  ds.setText('ABCDEFGHIJ');
  assert.deepEqual([rt.getField('a', 'x'), rt.getField('a', 'y')], ['ABCD', 'EFG']);
  ds.setText('AB');
  assert.deepEqual([rt.getField('a', 'x'), rt.getField('a', 'y')], ['AB  ', '   ']);
  assert.equal(ds.text(), 'AB     ');
});

test('DS texte : valeurs de déclaration (INZ) à leur position, trous et LEN en blancs', () => {
  const rt = declare([field('code', 3, 'ABC', 1), field('suffix', 3, 'XYZ', 6)], true, { length: 10 });
  const ds = textDsOf(rt.getVariable('a'));
  assert.equal(ds.length, 10);
  assert.equal(ds.text(), 'ABC  XYZ  ');
});

test('DS texte non qualifiée : les sous-zones sont des variables sur le même tampon', () => {
  const rt = declare([field('part1', 2), field('part2', 3)], false);
  rt.setVariable('part2', 'ZZZ');
  assert.equal(textDsOf(rt.getVariable('a')).text(), '  ZZZ');
});

test('DS texte : la copie par propagation donne les valeurs courantes, sans lien avec le tampon', () => {
  const rt = declare([field('x', 2, 'AB'), field('y', 2, 'CD')]);
  const copy = { ...rt.getVariable('a') };
  assert.deepEqual(copy, { x: 'AB', y: 'CD' });
  rt.setField('a', 'x', 'ZZ');
  assert.deepEqual(copy, { x: 'AB', y: 'CD' });
  assert.deepEqual(Object.keys(rt.getVariable('a')), ['x', 'y']);
  assert.deepEqual(rt.getVariable('a'), { x: 'ZZ', y: 'CD' });
});

test('DS non texte (sous-zone numérique, DIM) : objet simple inchangé', () => {
  const mixed = declare([field('x', 2), { name: 'n', type: { type: 'DataType', typeName: 'packed', length: 5, decimals: 0 }, value: 0 }]);
  assert.equal(textDsOf(mixed.getVariable('a')), undefined);
  const tableau = new Runtime();
  tableau.declareDataStructure('d', [field('x', 2)], true, {}, { max: 3, auto: false });
  assert.equal(tableau.isDsArray('d'), true);   // les éléments d'une DS tableau restent des objets simples
});

const { run } = require('./helpers');
const A = 'dcl-ds a qualified; x char(4); y char(3); end-ds;\n';

test('ds = chaîne : copie à gauche, blancs à droite, troncature à droite', () => {
  assert.deepEqual(run(A + `a = 'AB'; dsply '[' + a.x + '][' + a.y + ']';`), ['[AB  ][   ]']);
  assert.deepEqual(run(A + `a = 'ABCDEFGHIJ'; dsply a.x; dsply a.y;`), ['ABCD', 'EFG']);
  assert.deepEqual(run(A + `a.y = 'ZZZ'; a = 'AB'; dsply '[' + a.y + ']';`), ['[   ]']);
});

test('ds = variable char, varchar ou expression', () => {
  assert.deepEqual(run(A + `dcl-s t char(10) inz('ABCDEFG'); a = t; dsply a.y;`), ['EFG']);
  assert.deepEqual(run(A + `dcl-s v varchar(10) inz('XY'); a = v; dsply '[' + a.x + ']';`), ['[XY  ]']);
  assert.deepEqual(run(A + `a = 'AB' + 'CDE'; dsply a.x; dsply a.y;`), ['ABCD', 'E']);
});

test('ds1 = ds2 entre DS texte de dispositions et de longueurs différentes : copie d\'octets', () => {
  const b = 'dcl-ds b qualified; p char(3); q char(4); r char(2); end-ds;\n';
  assert.deepEqual(run(A + b + `a.x = 'ABCD'; a.y = 'EFG'; b = a; dsply b.p; dsply b.q; dsply '[' + b.r + ']';`), ['ABC', 'DEFG', '[  ]']);
  assert.deepEqual(run(A + b + `b.p = 'ABC'; b.q = 'DEFG'; b.r = 'HI'; a = b; dsply a.x; dsply a.y;`), ['ABCD', 'EFG']);
});

test('ds = valeur numérique, ou DS à sous-zone numérique : refus', () => {
  assert.throws(() => run(A + `a = 5;`), /pas encore support/i);
  const typed = 'dcl-ds n qualified; v packed(5:0); end-ds;\n';
  assert.throws(() => run(A + typed + `a = n;`), /pas encore support/i);
  assert.throws(() => run(A + typed + `n = 'ABC';`), /pas encore support/i);
});

const B = 'dcl-ds b len(10) qualified; code char(3) pos(1) inz(\'ABC\'); suffix char(3) pos(6) inz(\'XYZ\'); end-ds;\n';

test('DS lue comme texte : dsply, concaténation, comparaison avec complétion de blancs', () => {
  assert.deepEqual(run(B + `dsply b;`), ['ABC  XYZ']);
  assert.deepEqual(run(B + `dcl-s t char(14); t = b + '|' + 'k'; dsply t;`), ['ABC  XYZ  |k']);
  assert.deepEqual(run(B + `if b = 'ABC  XYZ'; dsply 'egal'; endif; if b <> 'ABC'; dsply 'diff'; endif;`), ['egal', 'diff']);
  assert.deepEqual(run(A + `a = 'ABC'; if a = 'ABC'; dsply 'vrai'; endif;`), ['vrai']);
});

test('chaîne = ds : CHAR plus court, plus long, VARCHAR', () => {
  assert.deepEqual(run(B + `dcl-s t char(4); t = b; dsply t;`), ['ABC']);
  assert.deepEqual(run(B + `dcl-s t char(12); t = b; dsply '[' + t + ']';`), ['[ABC  XYZ    ]']);
  assert.deepEqual(run(B + `dcl-s v varchar(20); v = b; dsply %char(%len(v));`), ['10']);
  assert.deepEqual(run(B + `dcl-s v varchar(4); v = b; dsply '[' + v + ']';`), ['[ABC ]']);
});

test('%LEN, %SIZE, %SUBST, %TRIM, %TRIMR, %TRIML d\'une DS texte', () => {
  assert.deepEqual(run(B + `dsply %char(%len(b)); dsply %char(%size(b));`), ['10', '10']);
  assert.deepEqual(run(B + `dsply %subst(b:6:3); dsply %subst(b:1:3);`), ['XYZ', 'ABC']);
  assert.deepEqual(run(B + `dsply '[' + %trim(b) + ']'; dsply '[' + %trimr(b) + ']';`), ['[ABC  XYZ]', '[ABC  XYZ]']);
  assert.deepEqual(run(A + `a = '  AB'; dsply '[' + %triml(a) + ']';`), ['[AB   ]']);
});

test('%SUBST(ds : p : n) = valeur : modifie le tampon et les sous-zones', () => {
  assert.deepEqual(run(B + `%subst(b:6:3) = '999'; dsply b.suffix; dsply b;`, undefined), ['999', 'ABC  999']);
  assert.deepEqual(run(B + `%subst(b:2:2) = 'ZZZZ'; dsply b.code;`), ['AZZ']);
});

test('DS texte en paramètre : CONST char(n) reçoit le texte, DS non texte toujours refusée', () => {
  const prog = B + `dcl-pr p; t char(4) const; end-pr;\ndcl-proc p; dcl-pi *n; t char(4) const; end-pi; dsply t; end-proc;\np(b);`;
  assert.deepEqual(run(prog.replace(/dcl-pr p; t char\(4\) const; end-pr;\n/, '')), ['ABC']);
  const typed = 'dcl-ds n qualified; v packed(5:0); end-ds;\n';
  assert.throws(() => run(typed + `dsply n;`), /utilisée comme valeur/);
});

test('DS texte en paramètre : LIKEDS (copie entrée/sortie, texte global), CHAR par référence refusé', () => {
  const m = 'dcl-ds m qualified; x char(3); end-ds;\ndcl-ds d likeds(m);\n';
  const proc = 'dcl-proc p; dcl-pi *n; q likeds(m); end-pi; q.x = \'zzz\'; q = \'QQQ\'; dsply q; end-proc;\n';
  assert.deepEqual(run(m + proc + `d.x = 'abc'; p(d); dsply d.x;`), ['QQQ', 'QQQ']);
  const ref = 'dcl-ds d qualified; x char(3) inz(\'abc\'); end-ds; dcl-proc p; dcl-pi *n; k char(3); end-pi; k = \'zzz\'; end-proc;\n';
  assert.throws(() => run(ref + 'p(d);'), /utilisée comme valeur/);
});
