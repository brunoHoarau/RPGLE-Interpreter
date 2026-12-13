// Dates : séparateurs explicites des formats (/ - . , &) et formats sans séparateur (suffixe 0) (réf. ILE RPG : Date Data Type, Time Data Type)
const test = require('node:test');
const assert = require('node:assert/strict');
const { run } = require('./helpers');

test('%CHAR(date : fmt avec séparateur)', () => {
  const out = run(`
    dcl-s d date inz(D'2026-10-04');
    dsply %char(d : *dmy-);
    dsply %char(d : *dmyy.);
    dsply %char(d : *ymd,);
    dsply %char(d : *mdy&);
    dsply %char(d : *jul-);
    dsply %char(d : *cymd.);
    dsply %char(d : *iso-);
    dsply %char(d : *usa/);
    dsply %char(d : *eur.);
  `);
  assert.deepEqual(out, ['04-10-26', '04.10.2026', '26,10,04', '10 04 26', '26-277', '126.10.04', '2026-10-04', '10/04/2026', '04.10.2026']);
});

test('%CHAR(date : fmt0) : sans séparateur', () => {
  const out = run(`
    dcl-s d date inz(D'2026-10-04');
    dsply %char(d : *iso0);
    dsply %char(d : *eur0);
    dsply %char(d : *ymd0);
    dsply %char(d : *longjul0);
    dsply %char(d : *cymd0);
  `);
  assert.deepEqual(out, ['20261004', '04102026', '261004', '2026277', '1261004']);
});

test('%CHAR(time : fmt) avec séparateur ou sans', () => {
  const out = run(`
    dcl-s t time inz(T'13.45.07');
    dsply %char(t : *hms:);
    dsply %char(t : *hms.);
    dsply %char(t : *hms,);
    dsply %char(t : *hms&);
    dsply %char(t : *iso0);
    dsply %char(t : *hms0);
    dsply %char(t : *usa0);
  `);
  assert.deepEqual(out, ['13:45:07', '13.45.07', '13,45,07', '13 45 07', '134507', '134507', '0145 PM']);
});

test('%CHAR(timestamp : *ISO0)', () => {
  const out = run(`
    dcl-s z timestamp inz(Z'2026-10-04-13.45.07.000089');
    dsply %char(z : *iso0);
    dsply %char(z : *iso);
  `);
  assert.deepEqual(out, ['20261004134507000089', '2026-10-04-13.45.07.000089']);
});

test('%DATE, %TIME et %TIMESTAMP lisent le séparateur choisi', () => {
  const out = run(`
    dsply %char(%date('04-10-26' : *dmy-));
    dsply %char(%date('04 10 2026' : *dmyy&));
    dsply %char(%date('26,10,04' : *ymd,));
    dsply %char(%date('20261004' : *iso0));
    dsply %char(%date('041026' : *dmy0));
    dsply %char(%date('2026277' : *longjul0));
    dsply %char(%time('13,45,07' : *hms,));
    dsply %char(%time('134507' : *hms0));
    dsply %char(%time('0145 PM' : *usa0));
    dsply %char(%timestamp('20261004134507000089' : *iso0));
  `);
  assert.deepEqual(out, ['2026-10-04', '2026-10-04', '2026-10-04', '2026-10-04', '2026-10-04', '2026-10-04', '13.45.07', '13.45.07', '13.45.00', '2026-10-04-13.45.07.000089']);
});

test('texte avec un autre séparateur que celui du format : statut 112', () => {
  const out = run(`
    dcl-s d date;
    monitor;
      d = %date('04/10/26' : *dmy-);
    on-error 112;
      dsply 'mauvais séparateur';
    endmon;
    monitor;
      d = %date('04.10-26' : *dmy-);
    on-error 112;
      dsply 'mélange';
    endmon;
    monitor;
      d = %date('2026100' : *iso0);
    on-error 112;
      dsply 'longueur';
    endmon;
  `);
  assert.deepEqual(out, ['mauvais séparateur', 'mélange', 'longueur']);
});

test('déclarations avec séparateur : taille, octets et affichage', () => {
  const out = run(`
    ctl-opt datfmt(*dmy-) timfmt(*hms&);
    dcl-s p pointer;
    dcl-s d date based(p);
    dcl-s t time(*hms.) based(p);
    dcl-s e date(*ymd.) based(p);
    dcl-s raw char(8) based(p);
    p = %alloc(8);
    d = d'2026-10-04';
    dsply raw;
    dsply d;
    t = t'13.45.07';
    dsply raw;
    dsply t;
    e = d'2026-10-04';
    dsply raw;
    dsply %char(%size(d)) + %char(%size(t));
    dcl-s z date datfmt(*mdy/) inz(D'2026-10-04');
    dsply z;
  `);
  assert.deepEqual(out, ['04-10-26', '04-10-26', '13.45.07', '13.45.07', '26.10.04', '88', '10/04/26']);
});

test('séparateur invalide pour le format ou format 0 en déclaration : refus', () => {
  assert.throws(() => run(`dcl-s d date(*usa-);`), /pas encore support|format/i);
  assert.throws(() => run(`dcl-s d date(*eur/);`), /pas encore support|format/i);
  assert.throws(() => run(`dcl-s d date(*iso,);`), /pas encore support|format/i);
  assert.throws(() => run(`dcl-s t time(*iso:);`), /pas encore support|format/i);
  assert.throws(() => run(`dcl-s d date(*iso0);`), /pas encore support|format/i);
  assert.throws(() => run(`dcl-s t time(*hms0);`), /pas encore support|format/i);
  assert.throws(() => run(`dcl-s d date inz(D'2026-10-04'); dsply %char(d : *usa-);`), /pas encore support|format/i);
  assert.throws(() => run(`dcl-s z timestamp; dsply %char(z : *iso-);`), /types incompatibles/i);
});
