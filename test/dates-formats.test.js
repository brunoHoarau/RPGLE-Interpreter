// Dates : formats externes de %CHAR, %DATE et %TIME (réf. ILE RPG : Date Data Type, %CHAR, %DATE)
const test = require('node:test');
const assert = require('node:assert/strict');
const { run } = require('./helpers');

test('%CHAR(date : fmt) pour les formats à 4 chiffres d\'année', () => {
  const out = run(`
    dcl-s d date inz(D'2026-10-04');
    dsply %char(d : *iso);
    dsply %char(d : *jis);
    dsply %char(d : *usa);
    dsply %char(d : *eur);
    dsply %char(d : *dmyy);
    dsply %char(d : *mdyy);
    dsply %char(d : *yymd);
    dsply %char(d : *longjul);
  `);
  assert.deepEqual(out, ['2026-10-04', '2026-10-04', '10/04/2026', '04.10.2026', '04/10/2026', '10/04/2026', '2026/10/04', '2026/277']);
});

test('%CHAR(date : fmt) pour les années à 2 et 3 chiffres', () => {
  const out = run(`
    dcl-s d date inz(D'2026-10-04');
    dsply %char(d : *mdy);
    dsply %char(d : *dmy);
    dsply %char(d : *ymd);
    dsply %char(d : *jul);
    dsply %char(d : *cymd);
    dsply %char(d : *cmdy);
    dsply %char(d : *cdmy);
  `);
  assert.deepEqual(out, ['10/04/26', '04/10/26', '26/10/04', '26/277', '126/10/04', '110/04/26', '104/10/26']);
});

test('%CHAR(time : fmt)', () => {
  const out = run(`
    dcl-s t time inz(T'13.45.07');
    dsply %char(t : *iso);
    dsply %char(t : *eur);
    dsply %char(t : *jis);
    dsply %char(t : *hms);
    dsply %char(t : *usa);
    dsply %char(%time('00.05.00') : *usa);
    dsply %char(%time('12.00.00') : *usa);
  `);
  assert.deepEqual(out, ['13.45.07', '13.45.07', '13:45:07', '13:45:07', '01:45 PM', '12:05 AM', '12:00 PM']);
});

test('%DATE(texte : fmt) lit chaque format', () => {
  const out = run(`
    dsply %char(%date('10/04/2026' : *usa));
    dsply %char(%date('04.10.2026' : *eur));
    dsply %char(%date('04/10/2026' : *dmyy));
    dsply %char(%date('2026/10/04' : *yymd));
    dsply %char(%date('2026/277' : *longjul));
    dsply %char(%date('10/04/26' : *mdy));
    dsply %char(%date('26/10/04' : *ymd));
    dsply %char(%date('04/10/39' : *dmy));
    dsply %char(%date('04/10/40' : *dmy));
    dsply %char(%date('26/277' : *jul));
    dsply %char(%date('126/10/04' : *cymd));
    dsply %char(%date('2026-10-04' : *iso));
  `);
  assert.deepEqual(out, ['2026-10-04', '2026-10-04', '2026-10-04', '2026-10-04', '2026-10-04', '2026-10-04', '2026-10-04',
    '2039-10-04', '1940-10-04', '2026-10-04', '2026-10-04', '2026-10-04']);
});

test('%TIME(texte : fmt)', () => {
  const out = run(`
    dsply %char(%time('01:45 PM' : *usa));
    dsply %char(%time('12:05 AM' : *usa));
    dsply %char(%time('13:45:07' : *jis));
    dsply %char(%time('13.45.07' : *eur));
    dsply %char(%time('13:45:07' : *hms));
  `);
  assert.deepEqual(out, ['13.45.00', '00.05.00', '13.45.07', '13.45.07', '13.45.07']);
});

test('texte non conforme au format : statut 112 interceptable', () => {
  const out = run(`
    dcl-s d date;
    monitor;
      d = %date('2026-10-04' : *usa);
    on-error 112;
      dsply 'invalide';
    endmon;
    monitor;
      d = %date('02/30/2026' : *usa);
    on-error 112;
      dsply 'jour';
    endmon;
  `);
  assert.deepEqual(out, ['invalide', 'jour']);
});

test('année hors de la fenêtre d\'un format court : statut 113', () => {
  const out = run(`
    dcl-s d date inz(D'2050-01-01');
    monitor;
      dsply %char(d : *ymd);
    on-error 113;
      dsply 'hors limites';
    endmon;
    dcl-s e date inz(D'1950-01-01');
    dsply %char(e : *ymd);
    dsply %char(e : *cymd);
  `);
  assert.deepEqual(out, ['hors limites', '50/01/01', '050/01/01']);
});

test('formats refusés : inconnu, JOBRUN, timestamp, heure avec format de date', () => {
  assert.throws(() => run(`dcl-s d date; dsply %char(d : *toto);`), /pas encore support|refus|inconnu/i);
  assert.throws(() => run(`dcl-s d date; dsply %char(d : *jobrun);`), /pas encore support/i);
  assert.throws(() => run(`dcl-s z timestamp; dsply %char(z : *usa);`), /types incompatibles|pas encore support/i);
  assert.throws(() => run(`dcl-s t time; dsply %char(t : *usa : *x);`), /au plus 2 arguments/i);
  assert.throws(() => run(`dcl-s t time; dsply %char(t : *mdy);`), /types incompatibles/i);
  assert.throws(() => run(`dcl-s d date; d = %date('x' : *ymd&);`), /./);
});
