// Pointeurs de procédure : POINTER(*PROC), %PADDR(littéral | prototype), EXTPROC(pointeur) (réf. ILE RPG : Procedure Pointer Data Type, %PADDR, EXTPROC)
const test = require('node:test');
const assert = require('node:assert/strict');
const { run, parse } = require('./helpers');
const NOT_SUPPORTED = /pas encore support/i;

const TWICE = `
dcl-proc twice;
  dcl-pi *n int(10);
    n int(10) value;
  end-pi;
  return n * 2;
end-proc;
`;

test('POINTER(*PROC) : valeur initiale *NULL, affectation de %PADDR, comparaisons', () => {
  assert.deepEqual(run(`
dcl-s fp pointer(*proc);
dcl-s gp pointer(*proc) inz(%paddr('TWICE'));
if fp = *null;
  dsply 'nul';
endif;
fp = %paddr('TWICE');
if fp = gp;
  dsply 'egaux';
endif;
fp = *null;
if fp <> gp;
  dsply 'differents';
endif;
`), ['nul', 'egaux', 'differents']);
});

test('appel par un prototype EXTPROC(pointeur) : procédure interne désignée par %PADDR(littéral)', () => {
  assert.deepEqual(run(`
dcl-s fp pointer(*proc);
dcl-pr doit int(10) extproc(fp);
  n int(10) value;
end-pr;
fp = %paddr('TWICE');
dsply doit(21);
${TWICE}`), ['42']);
});

test('%PADDR(prototype) : EXTPROC(nom) désigne la procédure, sinon le nom du prototype', () => {
  assert.deepEqual(run(`
dcl-s fp pointer(*proc);
dcl-pr doit int(10) extproc(fp);
  n int(10) value;
end-pr;
dcl-pr twice_pr int(10) extproc('TWICE');
  n int(10) value;
end-pr;
fp = %paddr(twice_pr);
dsply doit(4);
fp = %paddr(twice);
dsply doit(5);
${TWICE}`), ['8', '10']);
});

test('appel par un pointeur *NULL : erreur', () => {
  assert.throws(() => run(`
dcl-s fp pointer(*proc);
dcl-pr doit int(10) extproc(fp);
  n int(10) value;
end-pr;
dsply doit(1);
`), /\*NULL/);
});

test('appel par un pointeur sur une procédure inconnue : erreur', () => {
  assert.throws(() => run(`
dcl-s fp pointer(*proc);
dcl-pr doit int(10) extproc(fp);
  n int(10) value;
end-pr;
fp = %paddr('ABSENTE');
dsply doit(1);
`), /ABSENTE/);
});

test('pointeur de procédure et pointeur de données ne se mélangent pas', () => {
  assert.throws(() => run(`dcl-s fp pointer(*proc);\ndcl-s c char(1);\nfp = %addr(c);\n`), /incompatible|affect/i);
  assert.throws(() => run(`dcl-s fp pointer(*proc);\ndcl-s p pointer;\nfp = %paddr('TWICE');\np = fp;\n`), /incompatible|affect/i);
  assert.throws(() => run(`dcl-s p pointer;\np = %paddr('TWICE');\n`), /incompatible|affect/i);
  assert.throws(() => run(`dcl-s fp pointer(*proc);\ndcl-s p pointer;\ndcl-s c char(1);\np = %addr(c);\nfp = %paddr('TWICE');\nif fp = p;\n  dsply 'x';\nendif;\n`), /incompatible|pointeur/i);
});

test('refus : arithmétique, BASED, %PADDR d\'un nom qui n\'est pas un prototype, autre paramètre de POINTER', () => {
  assert.throws(() => run(`dcl-s fp pointer(*proc);\nfp = %paddr('TWICE');\nfp += 1;\n`), /pointeur de procédure|\*NULL|pointeur/i);
  assert.throws(() => run(`dcl-s fp pointer(*proc);\ndcl-s v char(5) based(fp);`), /pointeur de procédure|BASED/i);
  assert.throws(() => run(`dcl-s x char(5);\ndcl-s fp pointer(*proc);\nfp = %paddr(x);\n`), /%PADDR/);
  assert.throws(() => parse(`dcl-s fp pointer(*other);`), NOT_SUPPORTED);
});
