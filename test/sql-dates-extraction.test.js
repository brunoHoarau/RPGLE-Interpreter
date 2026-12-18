const test = require('node:test');
const assert = require('node:assert/strict');
const { run } = require('./helpers');

const context = () => ({
  tables: {
    EVT: {
      columns: [{ name: 'ID', type: 'int(10)' }, { name: 'D', type: 'date' }, { name: 'T', type: 'time' }, { name: 'TS', type: 'timestamp' }],
      data: [{ ID: 1, D: '2024-03-15', T: '13.45.10', TS: '2024-03-15-13.45.10.123456' }],
    },
  },
  programs: {},
});
// Évalue une expression sur la ligne 1 de EVT : renvoie [valeur, SQLCOD]
const one = (expr, decl = 'dcl-s r int(10);') =>
  run(`${decl}\nexec sql select ${expr} into :r from evt where id = 1;\ndsply r; dsply sqlcod;`, context());
const val = (expr, decl) => one(expr, decl)[0];

test('YEAR, MONTH, DAY, DAYOFMONTH : date, timestamp, chaîne', () => {
  assert.deepEqual([val('year(d)'), val('month(d)'), val('day(d)'), val('dayofmonth(ts)')], ['2024', '3', '15', '15']);
  assert.equal(val("year('2024-03-15')"), '2024');
  assert.equal(val("month('2024-03-15-10.20.30')"), '3');
  assert.equal(val("day('03/15/2024')"), '15');
});

test('HOUR, MINUTE, SECOND, MICROSECOND : heure, timestamp, chaîne ; une date vaut 0', () => {
  assert.deepEqual([val('hour(t)'), val('minute(t)'), val('second(t)'), val('hour(ts)'), val('microsecond(ts)')], ['13', '45', '10', '13', '123456']);
  assert.equal(val("minute('13.45.10')"), '45');
  assert.equal(val('hour(d)'), '0');
});

test('DAYOFWEEK (dimanche = 1), DAYOFWEEK_ISO (lundi = 1), DAYOFYEAR', () => {
  assert.deepEqual([val('dayofweek(d)'), val('dayofweek_iso(d)'), val('dayofyear(d)')], ['6', '5', '75']);
  assert.deepEqual([val("dayofweek('2024-03-17')"), val("dayofweek_iso('2024-03-17')"), val("dayofyear('2024-12-31')")], ['1', '7', '366']);
});

test('WEEK (semaine du dimanche, le 1er janvier est en semaine 1), WEEK_ISO, QUARTER', () => {
  assert.deepEqual([val('week(d)'), val('week_iso(d)'), val('quarter(d)')], ['11', '11', '1']);
  assert.equal(val("week('2024-01-06')"), '1');
  assert.equal(val("week('2024-01-07')"), '2');
  assert.equal(val("week('2024-12-31')"), '53');
  assert.equal(val("week_iso('2024-12-30')"), '1');
  assert.equal(val("week_iso('2021-01-03')"), '53');
  assert.equal(val("quarter('2024-12-01')"), '4');
});

test('DAYNAME et MONTHNAME (anglais, première lettre en majuscule)', () => {
  assert.deepEqual([val('dayname(d)', 'dcl-s r varchar(20);'), val('monthname(ts)', 'dcl-s r varchar(20);')], ['Friday', 'March']);
});

test('LAST_DAY et NEXT_DAY gardent le type de l\'argument', () => {
  assert.equal(val("last_day(date('2024-02-10'))", 'dcl-s r date;'), '2024-02-29');
  assert.equal(val("last_day(timestamp('2023-02-10-08.00.00'))", 'dcl-s r timestamp;'), '2023-02-28-08.00.00.000000');
  assert.equal(val("next_day(d, 'MON')", 'dcl-s r date;'), '2024-03-18');
  assert.equal(val("next_day(d, 'Friday')", 'dcl-s r date;'), '2024-03-22');
  assert.equal(val("next_day(ts, 'sun')", 'dcl-s r timestamp;'), '2024-03-17-13.45.10.123456');
  assert.equal(one("next_day(d, 'xyz')", 'dcl-s r date inz(d\'0001-01-01\');')[1], '-171');
});

test('DAYS, JULIAN_DAY, MIDNIGHT_SECONDS', () => {
  assert.equal(val('days(d)'), '738960');
  assert.equal(val("julian_day('1998-01-01')"), '2450815');
  assert.equal(val('midnight_seconds(t)'), '49510');
  assert.equal(val('midnight_seconds(d)'), '0');
});

test('EXTRACT : parties de date', () => {
  const x = unit => val(`extract(${unit} from d)`);
  assert.deepEqual(['year', 'quarter', 'month', 'day', 'dow', 'doy', 'week', 'decade', 'century', 'millennium'].map(x),
    ['2024', '1', '3', '15', '6', '75', '11', '202', '20', '2']);
  assert.equal(x('years'), '2024');
  assert.equal(x('epoch'), String(Date.UTC(2024, 2, 15) / 1000));
});

test('EXTRACT : parties d\'heure', () => {
  const x = unit => val(`extract(${unit} from ts)`, 'dcl-s r packed(14:6);');
  assert.deepEqual(['hour', 'minute', 'second', 'millisecond', 'microsecond'].map(x), ['13', '45', '10.123456', '10123.456', '10123456']);
  assert.equal(val('extract(hour from t)'), '13');
  assert.equal(val('extract(hour from d)'), '0');
});

test('un argument NULL donne NULL ; une chaîne invalide donne -180 ; un nombre est une durée', () => {
  const out = run(`dcl-s r int(10) inz(7); dcl-s i int(5);
    exec sql select year(null) into :r :i from evt where id = 1; dsply i; dsply r;`, context());
  assert.deepEqual(out, ['-1', '7']);
  assert.equal(one("year('2024-13-45')", 'dcl-s r int(10) inz(7);')[1], '-180');
  assert.equal(val('year(20240315)'), '2024');   // durée de date aaaammjj
  assert.throws(() => one('dayofweek(20240315)'), /pas encore support/);
});

test('une heure n\'a pas de date : YEAR(heure) est refusé (SQLCOD -401)', () => {
  assert.equal(one('year(time(t))', 'dcl-s r int(10) inz(7);')[1], '-401');
});

test('utilisables dans WHERE, ORDER BY et expressions', () => {
  const out = run(`dcl-s n int(10);
    exec sql select count(*) into :n from evt where year(d) = 2024 and month(d) + 1 = 4 and dayname(d) = 'Friday';
    dsply n;`, context());
  assert.deepEqual(out, ['1']);
});
