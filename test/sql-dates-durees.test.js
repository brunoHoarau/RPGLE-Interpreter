const test = require('node:test');
const assert = require('node:assert/strict');
const { run } = require('./helpers');

const CLOCK = { clock: () => new Date(2026, 9, 4, 13, 45, 7, 89) };
const context = () => ({
  tables: {
    EVT: {
      columns: [{ name: 'ID', type: 'int(10)' }, { name: 'D', type: 'date' }, { name: 'T', type: 'time' }, { name: 'TS', type: 'timestamp' }],
      data: [{ ID: 1, D: '2024-03-15', T: '13.45.10', TS: '2024-03-15-13.45.10.123456' }],
    },
  },
  programs: {},
});
const one = (expr, decl) =>
  run(`${decl}\nexec sql select ${expr} into :r from evt where id = 1;\ndsply r; dsply sqlcod;`, context(), CLOCK);
const date = expr => one(expr, 'dcl-s r date;')[0];
const time = expr => one(expr, 'dcl-s r time;')[0];
const stamp = expr => one(expr, 'dcl-s r timestamp;')[0];
const num = expr => one(expr, 'dcl-s r packed(20:6);')[0];
const months = expr => one(expr, 'dcl-s r packed(31:15);')[0];

test('date + durée étiquetée : jours, mois, années, au singulier comme au pluriel', () => {
  assert.equal(date('d + 1 day'), '2024-03-16');
  assert.equal(date('d + 20 days'), '2024-04-04');
  assert.equal(date('d + 2 months'), '2024-05-15');
  assert.equal(date('d + 1 year'), '2025-03-15');
  assert.equal(date('d - 1 month'), '2024-02-15');
  assert.equal(date('d - 15 days'), '2024-02-29');
  assert.equal(date('d + 1 year + 1 day'), '2025-03-16');
  assert.equal(date('d - 1 day - 1 month - 1 year'), '2023-02-14');
});

test('ajout de mois ou d\'années : le jour est ramené à la fin du mois si besoin', () => {
  assert.equal(date("date('2002-01-31') + 1 month"), '2002-02-28');
  assert.equal(date("(date('2002-01-31') + 1 month) + 1 month"), '2002-03-28');
  assert.equal(date("date('2002-01-31') + 2 months"), '2002-03-31');
  assert.equal(date("date('2024-02-29') + 1 year"), '2025-02-28');
  assert.equal(date("date('2024-03-31') - 1 month"), '2024-02-29');
});

test('la durée peut être une expression, une colonne ou une variable hôte', () => {
  assert.equal(date('d + (id + 1) days'), '2024-03-17');
  assert.equal(date('d + id months'), '2024-04-15');
  assert.equal(run(`dcl-s r date; dcl-s n int(10) inz(10);
    exec sql select d + :n days into :r from evt where id = 1; dsply r;`, context())[0], '2024-03-25');
  assert.equal(date('1 day + d'), '2024-03-16');
});

test('date ± durée de date (aaaammjj)', () => {
  assert.equal(date("date('2000-01-31') + 10203"), '2001-04-03');
  assert.equal(date("date('2001-04-03') - 10203"), '2000-01-31');
  assert.equal(date('d + 100'), '2024-04-15');
});

test('date - date : durée de date aaaammjj, négative si la première est la plus petite', () => {
  assert.equal(num("date('03/15/2000') - '12/31/1999'"), '215');
  assert.equal(num("date('2024-03-15') - date('2024-03-01')"), '14');
  assert.equal(num("date('2024-03-01') - date('2024-03-15')"), '-14');
  assert.equal(num("date('2024-03-15') - date('2023-01-10')"), '10205');
  assert.equal(one("char(d - timestamp('2024-03-10-10.00.00'))", 'dcl-s r char(30);')[0], '00000004140000.000000');
});

test('YEAR, MONTH, DAY d\'une durée de date', () => {
  const part = fn => one(`${fn}(date('2024-03-15') - date('2023-01-10'))`, 'dcl-s r int(10);')[0];
  assert.deepEqual([part('year'), part('month'), part('day')], ['1', '2', '5']);
});

test('heure ± durée étiquetée ou durée d\'heure ; dépassement de 24 h ignoré', () => {
  assert.equal(time('t + 1 hour'), '14.45.10');
  assert.equal(time('t + 30 minutes'), '14.15.10');
  assert.equal(time('t - 90 seconds'), '13.43.40');
  assert.equal(time("time('23.30.00') + 1 hour"), '00.30.00');
  assert.equal(time("time('00.10.00') - 1 hour"), '23.10.00');
  assert.equal(time('t + 10000'), '14.45.10');
  assert.equal(num("time('11:02:26') - '00:32:56'"), '102930');
  assert.equal(num("time('00.32.56') - time('11.02.26')"), '-102930');
});

test('timestamp ± durée étiquetée : report des heures sur la date', () => {
  assert.equal(stamp('ts + 1 day'), '2024-03-16-13.45.10.123456');
  assert.equal(stamp('ts + 36 hours'), '2024-03-17-01.45.10.123456');
  assert.equal(stamp('ts - 14 hours'), '2024-03-14-23.45.10.123456');
  assert.equal(stamp('ts + 1 month + 20 minutes'), '2024-04-15-14.05.10.123456');
  assert.equal(stamp('ts + 1.5 seconds'), '2024-03-15-13.45.11.623456');
  assert.equal(stamp('ts + 900000 microseconds'), '2024-03-15-13.45.11.023456');
  assert.equal(stamp("timestamp('2024-01-31-10.00.00') + 1 month"), '2024-02-29-10.00.00.000000');
});

test('timestamp - timestamp : durée convertie avec CHAR puis TIMESTAMPDIFF', () => {
  const diff = (interval, a, b) => one(`timestampdiff(${interval}, char(timestamp('${a}') - timestamp('${b}')))`, 'dcl-s r int(10);')[0];
  assert.equal(diff(16, '1997-03-01-00.00.00', '1997-02-01-00.00.00'), '30');
  assert.equal(diff(16, '1997-03-01-00.00.00', '1997-02-02-00.00.00'), '27');
  assert.equal(diff(64, '1997-09-01-00.00.00', '1997-08-02-00.00.00'), '0');
  assert.equal(diff(16, '2024-03-15-10.00.00', '2024-03-10-10.00.00'), '5');
  assert.equal(diff(8, '2024-03-15-10.00.00', '2024-03-10-10.00.00'), '120');
  assert.equal(diff(4, '2024-03-15-10.30.00', '2024-03-15-10.00.00'), '30');
  assert.equal(diff(2, '2024-03-15-10.00.30', '2024-03-15-10.00.00'), '30');
  assert.equal(diff(256, '2026-03-15-10.00.00', '2024-03-15-10.00.00'), '2');
  assert.equal(diff(128, '2024-09-15-10.00.00', '2024-03-15-10.00.00'), '2');
  assert.equal(diff(32, '2024-03-29-10.00.00', '2024-03-15-10.00.00'), '2');
  assert.equal(diff(16, '2024-03-10-10.00.00', '2024-03-15-10.00.00'), '-5');
});

test('la durée de timestamp, en texte : 14 chiffres, point, 6 chiffres', () => {
  assert.equal(one("char(timestamp('1997-03-01-00.00.00') - timestamp('1997-02-01-00.00.00'))", 'dcl-s r char(30);')[0], '00000100000000.000000');
  assert.equal(one("cast(timestamp('1997-03-01-00.00.00') - timestamp('1997-02-01-00.00.00') as char(22))", 'dcl-s r char(30);')[0], '00000100000000.000000');
});

test('ADD_MONTHS : fin de mois conservée, type de l\'argument gardé', () => {
  assert.equal(date("add_months('2024-01-31', 1)"), '2024-02-29');
  assert.equal(date("add_months(date('2024-02-29'), 1)"), '2024-03-31');
  assert.equal(date("add_months(date('2024-03-15'), -13)"), '2023-02-15');
  assert.equal(date("add_months(date('2007-01-31'), 1)"), '2007-02-28');
  assert.equal(stamp("add_months(ts, 2)"), '2024-05-15-13.45.10.123456');
  assert.equal(one('add_months(d, null)', 'dcl-s r date inz(d\'0001-01-01\');')[0], '0001-01-01');
});

test('MONTHS_BETWEEN : décimal sur la base de mois de 31 jours', () => {
  assert.equal(months("months_between('2005-01-17', '2005-02-17')"), '-1');
  // Les nombres sont des flottants JS : 15 chiffres significatifs seulement (la référence en donne 16)
  assert.ok(Math.abs(Number(months("months_between('2005-02-20', '2005-01-17')")) - 1.096774193548387) < 1e-13);
  assert.equal(months("months_between('2005-03-31', '2005-02-28')"), '1');
  assert.equal(months("months_between(date('2024-03-15'), date('2024-03-15'))"), '0');
});

test('comparaison et WHERE avec de l\'arithmétique de dates', () => {
  const n = where => run(`dcl-s n int(10);
    exec sql select count(*) into :n from evt where ${where}; dsply n; dsply sqlcod;`, context(), CLOCK);
  assert.deepEqual(n("d + 1 day = '2024-03-16'"), ['1', '0']);
  assert.deepEqual(n('d < current date - 30 days'), ['1', '0']);
  assert.deepEqual(n('current date - d > 20000'), ['1', '0']);
  assert.deepEqual(n("ts > timestamp('2024-03-15-13.45.10.123456') - 1 second"), ['1', '0']);
});

test('opérations interdites : SQLCOD -182', () => {
  const code = expr => one(expr, 'dcl-s r date inz(d\'0001-01-01\');')[1];
  assert.equal(code('d + 1 hour'), '-182');
  assert.equal(code('d + d'), '-182');
  assert.equal(code('d * 2'), '-182');
  assert.equal(one('t + 1 day', 'dcl-s r time;')[1], '-182');
  assert.equal(code("'2024-03-15' + 1 day"), '-182');
  assert.equal(code('1 day - d'), '-182');
});

test('dépassement de la plage des dates : SQLCOD -183', () => {
  assert.equal(one("date('9999-12-31') + 1 day", 'dcl-s r date inz(d\'0001-01-01\');')[1], '-183');
  assert.equal(one("date('0001-01-01') - 1 day", 'dcl-s r date inz(d\'0001-01-01\');')[1], '-183');
});

test('un opérande NULL donne NULL', () => {
  const out = run(`dcl-s r date inz(d'2000-01-01'); dcl-s i int(5);
    exec sql select date(null) + 1 day into :r :i from evt where id = 1; dsply i; dsply %char(r);`, context());
  assert.deepEqual(out, ['-1', '2000-01-01']);
});

test('une durée étiquetée hors d\'une addition ou soustraction est refusée', () => {
  assert.throws(() => one('2 days', 'dcl-s r int(10);'), /pas encore support/);
  assert.throws(() => one('d + 2 weeks', 'dcl-s r date;'), /pas encore support/);
});
