// DS texte : OVERLAY(cible {: pos | *NEXT}) et sous-zones qui se recouvrent sur le même tampon
const test = require('node:test');
const assert = require('node:assert/strict');
const { run, parse } = require('./helpers');

const DATE = `dcl-ds info qualified;
  dateiso char(10) inz('2026-12-03');
  annee char(4) overlay(dateiso : 1);
  sep1 char(1) overlay(dateiso : *next);
  mois char(2) overlay(dateiso : *next);
  sep2 char(1) overlay(dateiso : *next);
  jour char(2) overlay(dateiso : *next);
  codepays char(2) pos(15) inz('FR');
end-ds;\n`;

test('OVERLAY + *NEXT : une date découpée en année, mois, jour, sur les mêmes octets', () => {
  assert.deepEqual(run(DATE + `dsply info.annee; dsply info.mois; dsply info.jour; dsply %char(%len(info)); dsply info.codepays;`),
    ['2026', '12', '03', '16', 'FR']);
  assert.deepEqual(run(DATE + `info.annee = '1999'; dsply info.dateiso;`), ['1999-12-03']);
  assert.deepEqual(run(DATE + `info.dateiso = '2027-01-02'; dsply info.annee; dsply info.mois; dsply info.jour;`), ['2027', '01', '02']);
  assert.deepEqual(run(DATE + `info = 'XXXXYYYYYYZZZZ'; dsply info.annee; dsply info.sep1;`), ['XXXX', 'Y']);
});

test('*NEXT suit un curseur par cible, y compris pour des sous-overlays imbriqués', () => {
  const prog = `dcl-ds enreg qualified;
  blocglobal char(20);
  partiea char(8) overlay(blocglobal);
  sousa1 char(3) overlay(partiea);
  sousa2 char(5) overlay(partiea : *next);
  partieb char(12) overlay(blocglobal : *next);
end-ds;
enreg = '12345678ABCDEFGHIJKL';
dsply enreg.partiea; dsply enreg.sousa1; dsply enreg.sousa2; dsply enreg.partieb;
enreg.sousa2 = 'zzzzz'; dsply enreg.partiea; dsply enreg.blocglobal;`;
  assert.deepEqual(run(prog), ['12345678', '123', '45678', 'ABCDEFGHIJKL', '123zzzzz', '123zzzzzABCDEFGHIJKL']);
});

test('OVERLAY(nom de la DS : pos) équivaut à POS', () => {
  const prog = `dcl-ds d qualified; a char(3) overlay(d : 2); b char(2) overlay(d : 6); end-ds;
dsply %char(%len(d)); d = 'ABCDEFG'; dsply d.a; dsply d.b;`;
  assert.deepEqual(run(prog), ['7', 'BCD', 'FG']);
});

test('POS qui se chevauchent sur une DS texte : octets partagés', () => {
  const prog = `dcl-ds d qualified; tout char(6); debut char(2) pos(1); milieu char(3) pos(2); end-ds;
d.tout = 'ABCDEF'; dsply d.debut; dsply d.milieu; d.milieu = 'xyz'; dsply d.tout;`;
  assert.deepEqual(run(prog), ['AB', 'BCD', 'AxyzEF']);
});

test('INZ sur sous-zones qui se recouvrent : dans l\'ordre de déclaration, le dernier gagne ; sans INZ, rien n\'est écrasé', () => {
  const deux = `dcl-ds d qualified; a char(6) inz('ABCDEF'); b char(3) overlay(a : 2) inz('xyz'); end-ds; dsply d.a;`;
  assert.deepEqual(run(deux), ['AxyzEF']);
  const sans = `dcl-ds d qualified; a char(6) inz('ABCDEF'); b char(3) overlay(a : 2); end-ds; dsply d.a; dsply d.b;`;
  assert.deepEqual(run(sans), ['ABCDEF', 'BCD']);
});

test('OVERLAY : erreurs précises', () => {
  const ds = body => `dcl-ds d qualified; ${body} end-ds;`;
  assert.throws(() => parse(ds('a char(4); b char(2) overlay(zz);')), /OVERLAY\(ZZ\).*cible inconnue/);
  assert.throws(() => parse(ds('b char(2) overlay(a); a char(4);')), /OVERLAY\(A\).*cible inconnue/);
  assert.throws(() => parse(ds('a char(4) overlay(a);')), /OVERLAY\(A\).*cible inconnue/);
  assert.throws(() => parse(ds('a char(4); b char(2) pos(1) overlay(a);')), /POS et OVERLAY ne peuvent pas être combinés/);
  assert.throws(() => parse(ds('a char(4); b char(3) overlay(a : 3);')), /déborde de sa cible/);
  assert.throws(() => parse(ds('a char(4); b char(5) overlay(a);')), /déborde de sa cible/);
  assert.throws(() => parse(ds('a char(4); b char(2) overlay(a : 0);')), /entier supérieur ou égal à 1 ou \*NEXT/);
  assert.throws(() => parse(ds('a char(4); b char(2) overlay(a : x);')), /entier supérieur ou égal à 1 ou \*NEXT/);
  assert.throws(() => parse(ds('a char(4); b char(2) overlay(a : 1) overlay(a : 2);')), /OVERLAY indiqué deux fois/);
});

test('champ sans POS ni OVERLAY après un OVERLAY : position ambiguë refusée', () => {
  assert.throws(() => parse('dcl-ds d qualified; a char(4); b char(2) overlay(a); c char(3); end-ds;'), /position ambiguë, indiquez POS/);
  assert.doesNotThrow(() => parse('dcl-ds d qualified; a char(4); b char(2) overlay(a); c char(3) pos(5); end-ds;'));
});

test('recouvrement refusé dès qu\'une sous-zone n\'est pas CHAR (modèle de valeurs typées)', () => {
  assert.throws(() => parse('dcl-ds d qualified; a char(4); n packed(5:0) overlay(a); end-ds;'), /chevauchent/);
  assert.throws(() => parse('dcl-ds d qualified; a char(4) pos(1); n packed(5:0) pos(2); end-ds;'), /chevauchent/);
});

test('OVERLAY avec LEN(n) : la DS garde sa longueur déclarée, une sous-zone ne la dépasse pas', () => {
  assert.deepEqual(run(`dcl-ds d len(10) qualified; a char(4); b char(2) overlay(a : 3); end-ds; dsply %char(%len(d));`), ['10']);
  assert.throws(() => parse('dcl-ds d len(3) qualified; a char(4); b char(2) overlay(a : 3); end-ds;'), /RNF3434|inférieure à la fin/);
});
