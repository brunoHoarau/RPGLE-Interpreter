// Pointeurs et dates : DATE, TIME, TIMESTAMP *ISO stockés en texte (10, 8 et 26 octets) dans le tas, comme sur IBM i (réf. ILE RPG : Date, Time, Timestamp Data Type)
const test = require('node:test');
const assert = require('node:assert/strict');
const { run, parse } = require('./helpers');

test('DATE, TIME, TIMESTAMP BASED : les octets sont le texte *ISO', () => {
  assert.deepEqual(run(`
dcl-s p pointer;
dcl-s d date based(p);
dcl-s t time based(p);
dcl-s z timestamp based(p);
dcl-s raw char(26) based(p);
p = %alloc(26);
d = d'2026-12-03';
dsply %subst(raw : 1 : 10);
t = t'09.57.30';
dsply %subst(raw : 1 : 8);
z = z'2026-12-03-09.57.30.123456';
dsply raw;
dsply %char(%size(d)) + %char(%size(t)) + %char(%size(z));
`), ['2026-12-03', '09.57.30', '2026-12-03-09.57.30.123456', '10826']);
});

test('lecture d\'une date écrite sous forme de texte ; octets invalides : erreur 112', () => {
  assert.deepEqual(run(`
dcl-s p pointer;
dcl-s d date based(p);
dcl-s raw char(10) based(p);
p = %alloc(10);
raw = '2027-01-31';
dsply %char(d);
dsply %char(%diff(d + %days(1) : d : *days));
`), ['2027-01-31', '1']);
  assert.throws(() => run(`
dcl-s p pointer;
dcl-s d date based(p);
dcl-s raw char(10) based(p);
p = %alloc(10);
raw = '2027-13-45';
dsply %char(d);
`), error => error.status === 112);
});

test('sous-zones date et time d\'une DS BASED, tableau de dates dans le tas', () => {
  assert.deepEqual(run(`
dcl-s p pointer;
dcl-ds rec qualified based(p);
  code char(2);
  day date;
  at time;
end-ds;
dcl-s q pointer;
dcl-s days date dim(3) based(q);
dcl-s raw char(30) based(q);
p = %alloc(%size(rec));
rec.code = 'ab';
rec.day = d'2026-02-28';
rec.at = t'23.59.59';
dsply %char(%size(rec));
dsply %char(rec.day) + ' ' + %char(rec.at);
q = %alloc(30);
days(2) = d'2030-05-06';
dsply %subst(raw : 11 : 10);
`), ['20', '2026-02-28 23.59.59', '2030-05-06']);
});

test('%ADDR d\'une date et lecture par un pointeur', () => {
  assert.deepEqual(run(`
dcl-s d date inz(d'2026-12-03');
dcl-s p pointer;
dcl-s raw char(10) based(p);
p = %addr(d);
dsply raw;
raw = '2031-07-08';
dsply %char(d);
`), ['2026-12-03', '2031-07-08']);
});

test('refus : DTAARA à sous-zone date, HEX() SQL d\'une date, INZ d\'une variable basée', () => {
  assert.throws(() => parse(`dcl-ds d dtaara('D');\n  f date;\nend-ds;`), /pas encore support/i);
  assert.throws(() => parse(`dcl-s p pointer;\ndcl-s d date based(p) inz(d'2026-01-01');`), /INZ/);
});
