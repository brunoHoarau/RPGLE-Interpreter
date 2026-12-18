const test = require('node:test');
const assert = require('node:assert/strict');
const { run } = require('./helpers');

const CLOCK = { clock: () => new Date(2026, 9, 4, 13, 45, 7, 89) };
const context = () => ({
  tables: {
    EVT: {
      columns: [{ name: 'ID', type: 'int(10)' }, { name: 'D', type: 'date' }, { name: 'T', type: 'time' }, { name: 'TS', type: 'timestamp' }],
      data: [
        { ID: 1, D: '2024-03-15', T: '13.45.10', TS: '2024-03-15-13.45.10.000000' },
        { ID: 2, D: '2025-01-01', T: '08.00.00', TS: '2025-01-01-08.00.00.000000' },
      ],
    },
  },
  programs: {},
});
const one = (select, decl = 'dcl-s r varchar(40);') => run(`${decl}\nexec sql select ${select} into :r from evt where id = 1;\ndsply r; dsply sqlcod;`, context(), CLOCK);

test('variables hôtes DATE, TIME et TIMESTAMP : SELECT INTO depuis les colonnes', () => {
  const out = run(`
    dcl-s d date; dcl-s t time; dcl-s ts timestamp;
    exec sql select d, t, ts into :d, :t, :ts from evt where id = 1;
    dsply %char(d); dsply %char(t); dsply %char(ts); dsply sqlcod;
  `, context());
  assert.deepEqual(out, ['2024-03-15', '13.45.10', '2024-03-15-13.45.10.000000', '0']);
});

test('variable hôte DATE dans WHERE, INSERT et UPDATE', () => {
  const ctx = context();
  const out = run(`
    dcl-s d date inz(d'2024-03-15'); dcl-s n int(10);
    exec sql select id into :n from evt where d = :d; dsply n;
    d = d'2026-01-02';
    exec sql insert into evt (id, d) values (3, :d);
    d = d'2027-05-06';
    exec sql update evt set d = :d where id = 2;
    dsply sqlcod;
  `, ctx);
  assert.deepEqual(out, ['1', '0']);
  assert.equal(ctx.tables.EVT.data[2].D, '2026-01-02');
  assert.equal(ctx.tables.EVT.data[1].D, '2027-05-06');
});

test('DATE() : chaîne ISO, USA, EUR, forme yyyynnn, nombre et timestamp', () => {
  const dates = {
    "date('2024-03-15')": '2024-03-15', "date('03/15/2024')": '2024-03-15', "date('15.03.2024')": '2024-03-15',
    "date('2024075')": '2024-03-15', 'date(738960)': '2024-03-15', "date(timestamp('2024-03-15-10.20.30'))": '2024-03-15', 'date(ts)': '2024-03-15',
  };
  for (const [expr, expected] of Object.entries(dates)) {
    assert.deepEqual(one(expr, 'dcl-s r date;').slice(0, 1).map(s => s), [expected], expr);
  }
});

test('DATE() d\'une chaîne invalide : SQLCOD -180', () => {
  assert.deepEqual(one("date('2024-02-30')", 'dcl-s r date inz(d\'0001-01-01\');'), ['0001-01-01', '-180']);
  assert.deepEqual(one("date('abc')", 'dcl-s r date inz(d\'0001-01-01\');'), ['0001-01-01', '-180']);
});

test('TIME() : chaîne, date (minuit) et timestamp', () => {
  assert.equal(one("time('13.45.10')", 'dcl-s r time;')[0], '13.45.10');
  assert.equal(one("time('01:30 PM')", 'dcl-s r time;')[0], '13.30.00');
  assert.equal(one('time(d)', 'dcl-s r time;')[0], '00.00.00');
  assert.equal(one('time(ts)', 'dcl-s r time;')[0], '13.45.10');
});

test('TIMESTAMP() : une chaîne, une date, ou une date et une heure', () => {
  const stamp = expr => one(expr, 'dcl-s r timestamp;')[0];
  assert.equal(stamp("timestamp('2024-03-15-10.20.30')"), '2024-03-15-10.20.30.000000');
  assert.equal(stamp("timestamp('2024-03-15 10:20:30.123456')"), '2024-03-15-10.20.30.123456');
  assert.equal(stamp('timestamp(d)'), '2024-03-15-00.00.00.000000');
  assert.equal(stamp('timestamp(d, t)'), '2024-03-15-13.45.10.000000');
  assert.equal(stamp("timestamp('2024-03-15', '10.20.30')"), '2024-03-15-10.20.30.000000');
});

test('CURRENT DATE / TIME / TIMESTAMP et leurs variantes lisent l\'horloge', () => {
  const d = expr => one(expr, 'dcl-s r date;')[0];
  assert.equal(d('current date'), '2026-10-04');
  assert.equal(d('current_date'), '2026-10-04');
  assert.equal(d('curdate()'), '2026-10-04');
  const t = expr => one(expr, 'dcl-s r time;')[0];
  assert.equal(t('current time'), '13.45.07');
  assert.equal(t('current_time'), '13.45.07');
  assert.equal(t('curtime()'), '13.45.07');
  const ts = expr => one(expr, 'dcl-s r timestamp;')[0];
  assert.equal(ts('current timestamp'), '2026-10-04-13.45.07.089000');
  assert.equal(ts('current_timestamp'), '2026-10-04-13.45.07.089000');
  assert.equal(ts('now()'), '2026-10-04-13.45.07.089000');
});

test('une valeur date affectée à une variable alphanumérique : texte ISO', () => {
  assert.equal(one("date('03/15/2024')", 'dcl-s r char(10);')[0], '2024-03-15');
});

test('comparaisons : colonne, chaîne et variable hôte, valeurs de types date', () => {
  const n = where => run(`dcl-s n int(10); dcl-s d date inz(d'2024-06-01');
    exec sql select count(*) into :n from evt where ${where}; dsply n; dsply sqlcod;`, context(), CLOCK);
  assert.deepEqual(n("d > date('2024-06-01')"), ['1', '0']);
  assert.deepEqual(n('d < :d'), ['1', '0']);
  assert.deepEqual(n("d = '2024-03-15'"), ['1', '0']);
  assert.deepEqual(n("date('01/01/2025') = d"), ['1', '0']);
  assert.deepEqual(n('d < current date'), ['2', '0']);
  assert.deepEqual(n("d between date('2024-01-01') and date('2024-12-31')"), ['1', '0']);
  assert.deepEqual(n("ts >= timestamp('2025-01-01-00.00.00')"), ['1', '0']);
  assert.deepEqual(n("t > time('10.00.00')"), ['1', '0']);
});

test('comparer une date à une chaîne invalide : SQLCOD -180', () => {
  const out = run(`dcl-s n int(10); dcl-s d date inz(d'2024-06-01');
    exec sql select count(*) into :n from evt where :d = 'pas une date'; dsply sqlcod;`, context());
  assert.deepEqual(out, ['-180']);
});

test('une colonne qui s\'appelle DATE reste une colonne', () => {
  const ctx = context();
  ctx.tables.EVT.columns.push({ name: 'DATE', type: 'date' });
  ctx.tables.EVT.data[0].DATE = '2020-02-02';
  const out = run(`dcl-s r date; exec sql select date into :r from evt where id = 1; dsply %char(r);`, ctx);
  assert.deepEqual(out, ['2020-02-02']);
});

test('DATE(NULL) vaut NULL : indicateur à -1', () => {
  const out = run(`dcl-s d date inz(d'2024-03-15'); dcl-s i int(5);
    exec sql select date(null) into :d :i from evt where id = 1; dsply i; dsply %char(d);`, context());
  assert.deepEqual(out, ['-1', '2024-03-15']);
});

test('variable hôte DATE : sous-zone de DS, FETCH INTO', () => {
  const out = run(`
    dcl-ds r qualified; d date; end-ds; dcl-s d2 date; dcl-s n int(10);
    exec sql select d into :r.d from evt where id = 2; dsply %char(r.d);
    exec sql declare c cursor for select id, d from evt order by d desc;
    exec sql open c; exec sql fetch c into :n, :d2; dsply %char(d2); exec sql close c;
  `, context());
  assert.deepEqual(out, ['2025-01-01', '2025-01-01']);
});
