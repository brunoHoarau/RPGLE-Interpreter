// Dates : DATFMT, TIMFMT et formats de DATE(fmt), TIME(fmt) : octets, tailles, affichage (réf. ILE RPG : Date Data Type, DATFMT, TIMFMT)
const test = require('node:test');
const assert = require('node:assert/strict');
const { run } = require('./helpers');

test('%SIZE d\'une date ou d\'une heure selon son format', () => {
  const out = run(`
    dcl-s a date(*usa);
    dcl-s b date(*mdy);
    dcl-s c date(*jul);
    dcl-s e date(*cymd);
    dcl-s f date(*longjul);
    dcl-s g date datfmt(*eur);
    dcl-s h time(*usa);
    dcl-s i time timfmt(*hms);
    dcl-s j date(*iso);
    dsply %char(%size(a)) + ' ' + %char(%size(b)) + ' ' + %char(%size(c)) + ' ' + %char(%size(e));
    dsply %char(%size(f)) + ' ' + %char(%size(g)) + ' ' + %char(%size(h)) + ' ' + %char(%size(i)) + ' ' + %char(%size(j));
  `);
  assert.deepEqual(out, ['10 8 6 9', '8 10 8 8 10']);
});

test('ctl-opt DATFMT et TIMFMT : format par défaut des déclarations', () => {
  const out = run(`
    ctl-opt datfmt(*eur) timfmt(*usa);
    dcl-s d date inz(D'2026-10-04');
    dcl-s i date(*iso) inz(D'2026-10-04');
    dcl-s t time inz(T'13.45.00');
    dsply d;
    dsply i;
    dsply t;
    dsply %char(%size(d)) + ' ' + %char(%size(t));
    dsply %char(d + %days(1));
    dsply %char(%date());
  `, undefined);
  assert.equal(out[0], '04.10.2026');
  assert.equal(out[1], '2026-10-04');
  assert.equal(out[2], '01:45 PM');
  assert.equal(out[3], '10 8');
  assert.equal(out[4], '05.10.2026');
  assert.match(out[5], /^\d\d\.\d\d\.\d{4}$/);
});

test('%CHAR sans format : le format de la variable ; une expression : le format par défaut', () => {
  const out = run(`
    dcl-s a date(*usa) inz(D'2026-10-04');
    dcl-s b date(*mdy) inz(D'2026-10-04');
    dsply %char(a);
    dsply %char(b);
    dsply %char(a + %days(1));
    dsply %char(%date('2026-10-04'));
    dsply a;
  `);
  assert.deepEqual(out, ['10/04/2026', '10/04/26', '2026-10-05', '2026-10-04', '10/04/2026']);
});

test('les formats n\'empêchent pas la comparaison ni la copie entre variables', () => {
  const out = run(`
    dcl-s a date(*usa) inz(D'2026-10-04');
    dcl-s b date(*eur);
    b = a;
    dsply b;
    if a = b;
      dsply 'égal';
    endif;
    dsply %char(b : *iso);
  `);
  assert.deepEqual(out, ['04.10.2026', 'égal', '2026-10-04']);
});

test('octets dans le tas : le texte du format', () => {
  const out = run(`
    dcl-s p pointer;
    dcl-s d date(*usa) based(p);
    dcl-s m date(*mdy) based(p);
    dcl-s t time(*usa) based(p);
    dcl-s raw char(10) based(p);
    p = %alloc(10);
    d = d'2026-12-03';
    dsply raw;
    m = d'2026-12-03';
    dsply %subst(raw : 1 : 8);
    t = t'13.45.30';
    dsply %subst(raw : 1 : 8);
    raw = '01/31/2027';
    dsply %char(d : *iso);
  `);
  assert.deepEqual(out, ['12/03/2026', '12/03/26', '01:45 PM', '2027-01-31']);
});

test('octets invalides pour le format : erreur 112', () => {
  assert.throws(() => run(`
    dcl-s p pointer;
    dcl-s d date(*usa) based(p);
    dcl-s raw char(10) based(p);
    p = %alloc(10);
    raw = '2027-01-31';
    dsply d;
  `), /RNX0112/);
});

test('DS BASED : les sous-zones datées occupent la taille de leur format', () => {
  const out = run(`
    dcl-s p pointer;
    dcl-ds rec based(p) qualified;
      a date(*mdy);
      b char(2);
      c date(*usa);
    end-ds;
    dcl-s raw char(20) based(p);
    p = %alloc(20);
    rec.a = d'2026-12-03';
    rec.b = 'ab';
    rec.c = d'2026-12-03';
    dsply %subst(raw : 1 : 20);
    dsply %char(%size(rec));
  `);
  assert.deepEqual(out, ['12/03/26ab12/03/2026', '20']);
});

test('formats non supportés : refus explicite', () => {
  assert.throws(() => run(`dcl-s d date(*jobrun);`), /pas encore support/i);
  assert.throws(() => run(`dcl-s d date(*toto);`), /pas encore support/i);
  assert.throws(() => run(`dcl-s d date(*hms);`), /pas encore support|format/i);
  assert.throws(() => run(`dcl-s t time(*usa) datfmt(*eur);`), /pas encore support|format/i);
  assert.throws(() => run(`ctl-opt datfmt(*jobrun);`), /pas encore support/i);
  assert.throws(() => run(`ctl-opt datfmt(*hms);`), /pas encore support|format/i);
  assert.throws(() => run(`dcl-s z timestamp(*usa);`), /pas encore support/i);
});
