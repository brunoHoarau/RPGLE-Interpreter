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
const one = (expr, decl = 'dcl-s r varchar(80);') =>
  run(`${decl}\nexec sql select ${expr} into :r from evt where id = 1;\ndsply r; dsply sqlcod;`, context(), CLOCK);
const text = expr => one(expr)[0];
const fmt = (format, source = 'ts') => text(`varchar_format(${source}, '${format}')`);
const parsed = (value, format, extra = '') => one(`timestamp_format('${value}', '${format}'${extra})`, 'dcl-s r timestamp;')[0];

test('VARCHAR_FORMAT : éléments numériques de date et d\'heure', () => {
  assert.equal(fmt('YYYY-MM-DD HH24:MI:SS'), '2024-03-15 13:45:10');
  assert.equal(fmt('DD/MM/YYYY'), '15/03/2024');
  assert.deepEqual(['Y', 'YY', 'YYY', 'YYYY', 'RR', 'RRRR'].map(f => fmt(f)), ['4', '24', '024', '2024', '24', '2024']);
  assert.deepEqual(['D', 'DD', 'DDD', 'ID', 'Q', 'W', 'WW', 'IW', 'CC', 'J'].map(f => fmt(f)),
    ['6', '15', '075', '5', '1', '3', '11', '11', '21', '2460385']);
  assert.deepEqual(['HH', 'HH12', 'HH24', 'MI', 'SS', 'SSSSS'].map(f => fmt(f)), ['01', '01', '13', '45', '10', '49510']);
});

test('VARCHAR_FORMAT : fractions de seconde', () => {
  assert.deepEqual(['FF', 'FF3', 'FF1', 'FF9', 'MS', 'US', 'NNNNNN'].map(f => fmt(f)),
    ['123456', '123', '1', '123456000', '123', '123456', '123456']);
  assert.equal(fmt('YYYY-MM-DD-HH24-MI-SS-NNNNNN'), '2024-03-15-13-45-10-123456');
});

test('VARCHAR_FORMAT : noms de jours et de mois, dans la casse demandée', () => {
  assert.equal(fmt('Day, DD Month YYYY'), 'Friday, 15 March 2024');
  assert.deepEqual(['DAY', 'Day', 'day', 'DY', 'Dy', 'dy', 'MONTH', 'Month', 'month', 'MON', 'Mon', 'mon'].map(f => fmt(f)),
    ['FRIDAY', 'Friday', 'friday', 'FRI', 'Fri', 'fri', 'MARCH', 'March', 'march', 'MAR', 'Mar', 'mar']);
});

test('VARCHAR_FORMAT : indicateurs AM/PM et heure sur 12 heures', () => {
  assert.equal(fmt('HH:MI AM'), '01:45 PM');
  assert.equal(fmt('HH12:MI A.M.'), '01:45 P.M.');
  assert.equal(fmt('HH:MI AM', "timestamp('2024-03-15-00.30.00')"), '12:30 AM');
  assert.equal(fmt('HH:MI PM', "timestamp('2024-03-15-12.30.00')"), '12:30 PM');
});

test('VARCHAR_FORMAT : année ISO et semaine ISO', () => {
  assert.equal(fmt('IYYY-IW-ID', "timestamp('2021-01-03-00.00.00')"), '2020-53-7');
  assert.deepEqual(['I', 'IY', 'IYY', 'IYYY'].map(f => fmt(f, "date('2021-01-03')")), ['0', '20', '020', '2020']);
});

test('VARCHAR_FORMAT et TO_CHAR : date, chaîne, sans format', () => {
  assert.equal(fmt('YYYY-MM-DD HH24:MI:SS', 'd'), '2024-03-15 00:00:00');
  assert.equal(fmt('HH24', "'2024-03-15-10.20.30'"), '10');
  assert.equal(text('to_char(ts, \'DD.MM.YY\')'), '15.03.24');
  assert.equal(text('varchar_format(ts)'), '2024-03-15-13.45.10.123456');
  assert.equal(text("varchar_format(ts, 'YYYY') || 'x'"), '2024x');
});

test('VARCHAR_FORMAT : format invalide, argument NULL, numérique refusé', () => {
  assert.equal(one("varchar_format(ts, 'YYYY-XX')", 'dcl-s r varchar(80) inz(\'a\');')[1], '-171');
  const out = run(`dcl-s r varchar(20) inz('a'); dcl-s i int(5);
    exec sql select varchar_format(date(null), 'YYYY') into :r :i from evt where id = 1; dsply i;`, context());
  assert.deepEqual(out, ['-1']);
  assert.throws(() => one("varchar_format(id, '999')"), /pas encore support/);
});

test('TIMESTAMP_FORMAT, TO_DATE, TO_TIMESTAMP : lecture selon un format', () => {
  assert.equal(parsed('2024/03/15 10:20:30', 'YYYY/MM/DD HH24:MI:SS'), '2024-03-15-10.20.30.000000');
  assert.equal(parsed('999-3-9 5:7:2', 'YYYY-MM-DD HH24:MI:SS'), '0999-03-09-05.07.02.000000');
  assert.equal(parsed('15/03/2024', 'DD/MM/YYYY'), '2024-03-15-00.00.00.000000');
  assert.equal(one("to_date('15/03/2024', 'DD/MM/YYYY')", 'dcl-s r timestamp;')[0], '2024-03-15-00.00.00.000000');
  assert.equal(one("to_timestamp('15/03/2024 10:11', 'DD/MM/YYYY HH24:MI')", 'dcl-s r timestamp;')[0], '2024-03-15-10.11.00.000000');
  assert.equal(parsed('20240315134510', 'YYYYMMDDHH24MISS'), '2024-03-15-13.45.10.000000');
});

test('TIMESTAMP_FORMAT : AM/PM, jour de l\'année, jour julien, secondes depuis minuit', () => {
  assert.equal(parsed('03/15/2024 01:45 PM', 'MM/DD/YYYY HH:MI AM'), '2024-03-15-13.45.00.000000');
  assert.equal(parsed('03/15/2024 12:30 AM', 'MM/DD/YYYY HH:MI AM'), '2024-03-15-00.30.00.000000');
  assert.equal(parsed('03/15/2024 12:30 PM', 'MM/DD/YYYY HH:MI PM'), '2024-03-15-12.30.00.000000');
  assert.equal(parsed('03/15/2024 13:45 PM', 'MM/DD/YYYY HH24:MI AM'), '2024-03-15-13.45.00.000000');
  assert.equal(parsed('2024-075', 'YYYY-DDD'), '2024-03-15-00.00.00.000000');
  assert.equal(parsed('2460385', 'J'), '2024-03-15-00.00.00.000000');
  assert.equal(parsed('2024-03-15 49510', 'YYYY-MM-DD SSSSS'), '2024-03-15-13.45.10.000000');
});

test('TIMESTAMP_FORMAT : noms de mois et de jours, validés contre la date', () => {
  assert.equal(parsed('Mar 15 2024', 'MON DD YYYY'), '2024-03-15-00.00.00.000000');
  assert.equal(parsed('MARCH 15 2024', 'Month DD YYYY'), '2024-03-15-00.00.00.000000');
  assert.equal(parsed('Friday 2024-03-15', 'Day YYYY-MM-DD'), '2024-03-15-00.00.00.000000');
  assert.equal(parsed('6 2024-03-15', 'D YYYY-MM-DD'), '2024-03-15-00.00.00.000000');
  assert.equal(one("timestamp_format('Thursday 2024-03-15', 'Day YYYY-MM-DD')", 'dcl-s r timestamp inz(z\'0001-01-01-00.00.00.000000\');')[1], '-180');
});

test('TIMESTAMP_FORMAT : fractions de seconde et précision', () => {
  assert.equal(parsed('2024-03-15 10:20:30.123', 'YYYY-MM-DD HH24:MI:SS.FF3'), '2024-03-15-10.20.30.123000');
  assert.equal(parsed('2024-03-15 10:20:30.1', 'YYYY-MM-DD HH24:MI:SS.FF'), '2024-03-15-10.20.30.100000');
  assert.equal(parsed('2024-03-15 10:20:30.123456', 'YYYY-MM-DD HH24:MI:SS.NNNNNN'), '2024-03-15-10.20.30.123456');
  assert.equal(parsed('2024-03-15 10:20:30.123456', 'YYYY-MM-DD HH24:MI:SS.FF6', ', 3'), '2024-03-15-10.20.30.123000');
  assert.throws(() => parsed('2024-03-15 10:20:30.1234567', 'YYYY-MM-DD HH24:MI:SS.FF7'), /pas encore support/);
  assert.throws(() => parsed('2024-03-15', 'YYYY-MM-DD', ', 9'), /pas encore support/);
});

test('TIMESTAMP_FORMAT : composantes absentes (année et mois courants, jour 1) et années sur 1 ou 2 chiffres', () => {
  assert.equal(parsed('03-15', 'MM-DD'), '2026-03-15-00.00.00.000000');
  assert.equal(parsed('10:20', 'HH24:MI'), '2026-10-01-10.20.00.000000');
  assert.equal(parsed('24-03-15', 'YY-MM-DD'), '2024-03-15-00.00.00.000000');
  assert.equal(parsed('4-03-15', 'Y-MM-DD'), '2024-03-15-00.00.00.000000');
  assert.equal(parsed('86-03-15', 'RR-MM-DD'), '1986-03-15-00.00.00.000000');
  assert.equal(parsed('24-03-15', 'RR-MM-DD'), '2024-03-15-00.00.00.000000');
});

test('TIMESTAMP_FORMAT : chaîne invalide -180, format invalide -171, NULL', () => {
  const code = (value, format) => one(`timestamp_format('${value}', '${format}')`, 'dcl-s r timestamp inz(z\'0001-01-01-00.00.00.000000\');')[1];
  assert.equal(code('2024-13-01', 'YYYY-MM-DD'), '-180');
  assert.equal(code('2024-02-30', 'YYYY-MM-DD'), '-180');
  assert.equal(code('2024-03-15x', 'YYYY-MM-DD'), '-180');
  assert.equal(code('abc', 'YYYY-MM-DD'), '-180');
  assert.equal(code('2024', 'YY YYYY'), '-171');
  const out = run(`dcl-s r timestamp inz(z'2000-01-01-00.00.00.000000'); dcl-s i int(5);
    exec sql select timestamp_format(null, 'YYYY') into :r :i from evt where id = 1; dsply i;`, context());
  assert.deepEqual(out, ['-1']);
});

test('CHAR d\'une date ou d\'une heure : formats ISO, USA, EUR, JIS', () => {
  assert.deepEqual(['d', 'd, iso', 'd, usa', 'd, eur', 'd, jis'].map(a => text(`char(${a})`)), ['2024-03-15', '2024-03-15', '03/15/2024', '15.03.2024', '2024-03-15']);
  assert.deepEqual(['t', 't, iso', 't, usa', 't, eur', 't, jis'].map(a => text(`char(${a})`)), ['13.45.10', '13.45.10', '01:45 PM', '13.45.10', '13:45:10']);
  assert.equal(text('char(ts)'), '2024-03-15-13.45.10.123456');
  assert.equal(text('varchar(d, usa)'), '03/15/2024');
  assert.equal(text('char(d) || char(t)'), '2024-03-1513.45.10');
});

test('CHAR : format interdit pour un timestamp, LOCAL non simulé', () => {
  assert.equal(one('char(ts, usa)', 'dcl-s r varchar(80) inz(\'a\');')[1], '-171');
  assert.throws(() => one('char(d, local)'), /pas encore support/);
});

test('CAST d\'une date ou d\'une heure en CHAR', () => {
  assert.equal(one('cast(d as char(10))', 'dcl-s r char(10);')[0], '2024-03-15');
  assert.equal(one('cast(t as varchar(8))')[0], '13.45.10');
});

test('TIMESTAMP_ISO : date (minuit), heure (date du jour), chaîne', () => {
  assert.equal(one('timestamp_iso(d)', 'dcl-s r timestamp;')[0], '2024-03-15-00.00.00.000000');
  assert.equal(one('timestamp_iso(t)', 'dcl-s r timestamp;')[0], '2026-10-04-13.45.10.000000');
  assert.equal(one("timestamp_iso('2024-03-15-10.20.30')", 'dcl-s r timestamp;')[0], '2024-03-15-10.20.30.000000');
});
