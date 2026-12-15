// Data areas : DTAARA (champ, DS), IN / OUT / UNLOCK, DTAARA(*AUTO)
const test = require('node:test');
const assert = require('node:assert/strict');
const { run, parse } = require('./helpers');
const NOT_SUPPORTED = /pas encore support/i;

const ctx = dataAreas => ({ tables: {}, programs: {}, displays: {}, dataAreas });

test('IN lit la data area (nom du champ par défaut)', () => {
  assert.deepEqual(run(`
dcl-s mydta char(5) dtaara;
in mydta;
dsply mydta;
`, ctx({ MYDTA: 'hello' })), ['hello']);
});

test('DTAARA(nom) : nom externe littéral, bibliothèque ignorée', () => {
  assert.deepEqual(run(`
dcl-s v char(3) dtaara('MYLIB/EXT');
in v;
dsply v;
`, ctx({ EXT: 'abc' })), ['abc']);
});

test('DTAARA(constante nommée)', () => {
  assert.deepEqual(run(`
dcl-c NAME 'EXT';
dcl-s v char(3) dtaara(NAME);
in v;
dsply v;
`, ctx({ EXT: 'xyz' })), ['xyz']);
});

test('data area numérique (packed)', () => {
  assert.deepEqual(run(`
dcl-s total packed(7:2) dtaara;
in *lock total;
total += 1.5;
out total;
in total;
dsply total;
`, ctx({ TOTAL: 10.25 })), ['11.75']);
});

test('IN *LOCK puis OUT : la valeur est écrite dans le contexte', () => {
  const context = ctx({ CPT: '0001' });
  run(`
dcl-s cpt char(4) dtaara;
in *lock cpt;
cpt = '0002';
out cpt;
`, context);
  assert.equal(context.dataAreas.CPT, '0002');
});

test('OUT sans IN *LOCK préalable : erreur 412', () => {
  assert.throws(() => run(`
dcl-s cpt char(4) dtaara;
in cpt;
out cpt;
`, ctx({ CPT: '0001' })), /412/);
});

test('OUT déverrouille ; OUT *LOCK garde le verrou', () => {
  const context = ctx({ CPT: '0001' });
  assert.throws(() => run(`
dcl-s cpt char(4) dtaara;
in *lock cpt;
out cpt;
out cpt;
`, context), /412/);
  assert.doesNotThrow(() => run(`
dcl-s cpt char(4) dtaara;
in *lock cpt;
out *lock cpt;
out cpt;
`, context));
});

test('UNLOCK retire le verrou sans écrire', () => {
  const context = ctx({ CPT: '0001' });
  assert.throws(() => run(`
dcl-s cpt char(4) dtaara;
in *lock cpt;
cpt = '9999';
unlock cpt;
out cpt;
`, context), /412/);
  assert.equal(context.dataAreas.CPT, '0001');
});

test('data area absente : erreur 401, interceptée par (E)', () => {
  assert.throws(() => run(`
dcl-s v char(3) dtaara;
in v;
`, ctx({})), /401/);
  assert.deepEqual(run(`
dcl-s v char(3) dtaara;
in(e) v;
dsply %error;
dsply %status;
`, ctx({})), ['true', '401']);
});

test('longueur ou type différent de la data area : erreur 411', () => {
  assert.throws(() => run(`dcl-s v char(3) dtaara; in v;`, ctx({ V: 'abcd' })), /411/);
  assert.throws(() => run(`dcl-s v packed(5:0) dtaara; in v;`, ctx({ V: 'abc' })), /411/);
});

test('IN *DTAARA et OUT *DTAARA : toutes les data areas du programme', () => {
  const context = ctx({ A: '1', B: '2' });
  assert.deepEqual(run(`
dcl-s a char(1) dtaara;
dcl-s b char(1) dtaara;
in *lock *dtaara;
dsply a;
dsply b;
a = '7';
b = '8';
out *dtaara;
`, context), ['1', '2']);
  assert.deepEqual([context.dataAreas.A, context.dataAreas.B], ['7', '8']);
});

test('DS DTAARA(*AUTO) : lue à l\'initialisation, écrite en fin de programme avec LR', () => {
  const context = ctx({ INFO: 'Acme      Paris     ' });
  assert.deepEqual(run(`
dcl-ds info dtaara(*auto);
  company char(10);
  city char(10);
end-ds;
dsply company;
city = 'Lyon';
*inlr = *on;
`, context), ['Acme']);
  assert.equal(context.dataAreas.INFO, 'Acme      Lyon      ');
});

test('DS DTAARA(*AUTO) sans LR : pas d\'écriture', () => {
  const context = ctx({ INFO: 'Acme      ' });
  run(`
dcl-ds info dtaara(*auto);
  company char(10);
end-ds;
company = 'Autre';
return;
`, context);
  assert.equal(context.dataAreas.INFO, 'Acme      ');
});

test('DS DTAARA(*AUTO) absente : créée à blanc', () => {
  const context = ctx({});
  assert.deepEqual(run(`
dcl-ds info dtaara(*auto : 'MYLIB/NEWDTA');
  company char(4);
end-ds;
dsply '[' + company + ']';
company = 'ab';
*inlr = *on;
`, context), ['[    ]']);
  assert.equal(context.dataAreas.NEWDTA, 'ab  ');
});

test('DS DTAARA(*USRCTL) : IN / OUT explicites', () => {
  const context = ctx({ CFG: 'ab' });
  assert.deepEqual(run(`
dcl-ds cfg dtaara(*usrctl);
  x char(1);
  y char(1);
end-ds;
in *lock cfg;
dsply y;
y = 'Z';
out cfg;
`, context), ['b']);
  assert.equal(context.dataAreas.CFG, 'aZ');
});

test('DS DTAARA(*AUTO : *USRCTL) accepte IN / OUT', () => {
  assert.doesNotThrow(() => parse(`
dcl-ds cfg dtaara(*auto : *usrctl);
  x char(2);
end-ds;
in cfg;
`));
});

test('IN, OUT sur un nom sans DTAARA : refusé à l\'analyse', () => {
  assert.throws(() => parse(`dcl-s v char(3); in v;`), /V.*DTAARA/i);
  assert.throws(() => parse(`dcl-s v char(3); out v;`), /V.*DTAARA/i);
  assert.throws(() => parse(`in zz;`), /ZZ/);
});

test('DS DTAARA(*AUTO) seule : IN / OUT refusés (sans *USRCTL)', () => {
  assert.throws(() => parse(`
dcl-ds cfg dtaara(*auto);
  x char(2);
end-ds;
in cfg;
`), /USRCTL/i);
});

test('IN *LOCK sur *LDA refusé', () => {
  assert.throws(() => parse(`dcl-s v char(3) dtaara(*lda); in *lock v;`), /LDA/);
});

test('DTAARA : type non supporté, sous-zone : refusés', () => {
  assert.throws(() => parse(`dcl-s v date dtaara;`), NOT_SUPPORTED);
  assert.throws(() => parse(`dcl-s v int(10) dtaara;`), NOT_SUPPORTED);
  assert.throws(() => parse(`dcl-ds d; a char(2) dtaara; end-ds;`), NOT_SUPPORTED);
});

test('DS DTAARA à sous-zones packed, zoned, int, varchar : lecture par IN, octets IBM i', () => {
  assert.deepEqual(run(`
dcl-ds d dtaara('D');
  code char(2);
  n packed(5:0);
  w int(5);
  z zoned(3:0);
end-ds;
in d;
dsply code;
dsply %char(n);
dsply %char(w);
dsply %char(z);
`, ctx({ D: 'AB\x01\x23\x4F\x01\x02\xF1\xF2\xD3' })), ['AB', '1234', '258', '-123']);
});

test('DS DTAARA à sous-zones numériques : IN *LOCK puis OUT écrit les octets dans le contexte', () => {
  const context = ctx({ D: 'AB\x00\x00\x0F\x00\x00' });
  run(`
dcl-ds d dtaara('D');
  code char(2);
  n packed(5:0);
  w int(5);
end-ds;
in *lock d;
n = 99;
w = 258;
out d;
`, context);
  assert.equal(context.dataAreas.D, 'AB\x00\x09\x9F\x01\x02');
});

test('DS DTAARA(*AUTO) à sous-zone numérique : lue à l\'initialisation, écrite en fin de programme avec LR', () => {
  const context = ctx({ INFO: 'ZZ\x00\x00\x5F' });
  assert.deepEqual(run(`
dcl-ds info dtaara(*auto);
  code char(2);
  qty packed(5:0);
end-ds;
dsply %char(qty);
qty = 42;
*inlr = *on;
`, context), ['5']);
  assert.equal(context.dataAreas.INFO, 'ZZ\x00\x04\x2F');
});

test('DS DTAARA à sous-zone numérique : longueur différente de la data area : erreur 411 ; date refusée', () => {
  assert.throws(() => run(`dcl-ds d dtaara('D');\n  n packed(5:0);\nend-ds;\nin d;`, ctx({ D: 'xx' })), /411|caractères/);
  assert.throws(() => parse(`dcl-ds d dtaara('D');\n  f date;\nend-ds;`), NOT_SUPPORTED);
});

test('dataareas.json : chargé depuis le dossier de contexte', () => {
  const fs = require('fs');
  const os = require('os');
  const path = require('path');
  const { loadContextFromFolder } = require('../out/context');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dtaara-'));
  fs.writeFileSync(path.join(dir, 'dataareas.json'), JSON.stringify({ 'mylib/cpt': '0042', total: 12.5 }));
  const context = loadContextFromFolder(dir);
  assert.deepEqual(context.dataAreas, { CPT: '0042', TOTAL: 12.5 });
  fs.writeFileSync(path.join(dir, 'dataareas.json'), JSON.stringify({ a: [1] }));
  assert.throws(() => loadContextFromFolder(dir), /texte ou un nombre/);
});

// DTAARA(variable) (free form) : le nom est lu dans la variable au IN ; un verrou fige la data area (doc IBM, DTAARA(*VAR), opération IN)
test('DTAARA(variable) : le nom est lu au moment du IN, bibliothèque ignorée, blancs de fin ignorés', () => {
  assert.deepEqual(run(`
dcl-s nm char(20);
dcl-s v char(3) dtaara(nm);
nm = 'MYLIB/DTA1';
in v;
dsply v;
nm = 'DTA2';
in v;
dsply v;
`, ctx({ DTA1: 'one', DTA2: 'two' })), ['one', 'two']);
});

test('DTAARA(variable) : data area verrouillée, le nom de la variable n\'est plus consulté jusqu\'à OUT ou UNLOCK', () => {
  const dataAreas = { DTA5: 'old', DTA5B: 'bbb' };
  assert.deepEqual(run(`
dcl-s nm varchar(21);
dcl-s v char(3) dtaara(nm);
nm = 'MYLIB/DTA5';
in *lock v;
nm = 'MYLIB/DTA5B';
v = 'new';
out v;
in *lock v;
dsply v;
`, ctx(dataAreas)), ['bbb']);
  assert.equal(dataAreas.DTA5, 'new');
});

test('DTAARA(variable) : la casse du nom compte (nom en minuscules introuvable, 401)', () => {
  assert.deepEqual(run(`
dcl-s nm char(10);
dcl-s v char(3) dtaara(nm);
nm = 'qtemp/dta1';
in(e) v;
dsply %char(%status());
`, ctx({ DTA1: 'one' })), ['401']);
});

test('DTAARA(variable) : variable non alphanumérique refusée à l\'exécution', () => {
  assert.throws(() => run(`
dcl-s nm int(10);
dcl-s v char(3) dtaara(nm);
in v;
`, ctx({ DTA1: 'one' })), /DTAARA.*NM/i);
});

test('DTAARA(*PDA) : déclaration acceptée, IN / OUT en erreur 402 (job non prestart), interceptée par (E)', () => {
  assert.throws(() => run(`dcl-s v char(3) dtaara(*pda); in v;`, ctx({})), /402/);
  assert.throws(() => run(`dcl-s v char(3) dtaara(*pda); v = 'ABC'; out v;`, ctx({})), /402/);
  assert.deepEqual(run(`
dcl-s v char(3) dtaara(*pda);
in(e) v;
dsply %error;
dsply %status;
`, ctx({})), ['true', '402']);
});

test('DTAARA(*PDA) : *LOCK refusé, DS *AUTO en 402 au démarrage', () => {
  assert.throws(() => parse(`dcl-s v char(3) dtaara(*pda); in *lock v;`), /PDA/);
  assert.throws(() => run(`dcl-ds d dtaara(*auto : *pda); a char(3); end-ds;`, ctx({})), /402/);
});
