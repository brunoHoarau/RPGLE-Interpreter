const test = require('node:test');
const assert = require('node:assert/strict');
const { run } = require('./helpers');

const context = () => ({
  tables: {
    EVT: {
      columns: [{ name: 'ID', type: 'int(10)' }, { name: 'D', type: 'date' }, { name: 'TS', type: 'timestamp' }],
      data: [
        { ID: 1, D: '2024-03-15', TS: '2024-03-15-13.45.10.000000' },
        { ID: 2, D: '2025-01-01', TS: '2025-01-01-08.00.00.000000' },
        { ID: 3, D: '2024-12-31', TS: '2024-12-31-23.59.59.000000' },
      ],
    },
    ORD: {
      columns: [{ name: 'EID', type: 'int(10)' }, { name: 'DUE', type: 'date' }],
      data: [{ EID: 1, DUE: '2024-03-20' }, { EID: 2, DUE: '2024-12-25' }],
    },
  },
  programs: {},
});
const run1 = (code, decl = '') => run(`${decl}\n${code}\ndsply sqlcod;`, context());

test('jointure : arithmétique de dates sur les colonnes des deux tables', () => {
  assert.deepEqual(run1(`exec sql select count(*) into :n from evt e join ord o on e.id = o.eid where e.d + 10 days > o.due; dsply n;`, 'dcl-s n int(10);'), ['2', '0']);
  assert.deepEqual(run1(`exec sql select e.d + 1 day into :d from evt e join ord o on e.id = o.eid where e.id = 1; dsply %char(d);`, 'dcl-s d date;'), ['2024-03-16', '0']);
  assert.deepEqual(run1(`exec sql select o.due - e.d into :n from evt e join ord o on e.id = o.eid where e.id = 1; dsply n;`, 'dcl-s n packed(8);'), ['5', '0']);
});

test('jointure : condition ON avec des dates', () => {
  assert.deepEqual(run1(`exec sql select count(*) into :n from evt e join ord o on o.due > e.d - 1 month and e.id = o.eid; dsply n;`, 'dcl-s n int(10);'), ['2', '0']);
  assert.deepEqual(run1(`exec sql select count(*) into :n from evt e left join ord o on o.due between e.d and e.d + 10 days; dsply n;`, 'dcl-s n int(10);'), ['3', '0']);
});

test('jointure : un type DATE incompatible reste refusé (-401)', () => {
  assert.deepEqual(run1(`exec sql select year(time(e.d)) into :n from evt e join ord o on e.id = o.eid where e.id = 1; dsply n;`, 'dcl-s n int(10) inz(9);').slice(1), ['-401']);
});

test('MIN et MAX d\'une colonne date : valeur date utilisable dans une expression', () => {
  assert.deepEqual(run1(`exec sql select max(d) + 1 day into :d from evt; dsply %char(d);`, 'dcl-s d date;'), ['2025-01-02', '0']);
  assert.deepEqual(run1(`exec sql select year(max(d)) into :n from evt; dsply n;`, 'dcl-s n int(10);'), ['2025', '0']);
  assert.deepEqual(run1(`exec sql select max(d) - min(d) into :n from evt; dsply n;`, 'dcl-s n packed(8);'), ['917', '0']);
  assert.deepEqual(run1(`exec sql select count(*) into :n from evt group by year(d) having max(d) > date('2024-12-01') order by 1 fetch first 1 row only; dsply n;`, 'dcl-s n int(10);'), ['1', '0']);
});

test('MIN et MAX de date : sortie en texte ISO dans une variable alphanumérique', () => {
  assert.deepEqual(run1(`exec sql select min(d) into :c from evt; dsply c;`, 'dcl-s c char(10);'), ['2024-03-15', '0']);
  assert.deepEqual(run1(`exec sql select min(due) into :d from ord; dsply %char(d);`, 'dcl-s d date;'), ['2024-03-20', '0']);
});

test('sous-requête : valeur date calculée', () => {
  assert.deepEqual(run1(`exec sql select count(*) into :n from evt where d > (select min(due) - 1 year from ord); dsply n;`, 'dcl-s n int(10);'), ['3', '0']);
  assert.deepEqual(run1(`exec sql select count(*) into :n from evt where d = (select max(d) from evt); dsply n;`, 'dcl-s n int(10);'), ['1', '0']);
});

test('ORDER BY, GROUP BY, DISTINCT sur des expressions de date', () => {
  assert.deepEqual(run1(`exec sql select id into :n from evt order by d + 1 day desc fetch first 1 row only; dsply n;`, 'dcl-s n int(10);'), ['2', '0']);
  assert.deepEqual(run1(`exec sql select id into :n from evt order by month(d) desc, id fetch first 1 row only; dsply n;`, 'dcl-s n int(10);'), ['3', '0']);
  assert.deepEqual(run1(`exec sql select count(*) into :n from evt group by d + 1 month order by 1 desc, d + 1 month fetch first 1 row only; dsply n;`, 'dcl-s n int(10);'), ['1', '0']);
  assert.deepEqual(run1(`exec sql select count(*) into :n from (select distinct year(d) from evt) t; dsply n;`, 'dcl-s n int(10);'), ['2', '0']);
  assert.deepEqual(run1(`exec sql select count(*) into :n from (select distinct d + 1 day from evt) t; dsply n;`, 'dcl-s n int(10);'), ['3', '0']);
});

test('ORDER BY sur une expression de date : ordre chronologique, pas alphabétique d\'un texte', () => {
  const ctx = context();
  ctx.tables.EVT.data.push({ ID: 4, D: '0999-01-01', TS: '0999-01-01-00.00.00.000000' });
  const out = run(`dcl-s n int(10); exec sql select id into :n from evt order by d - 1 day fetch first 1 row only; dsply n;`, ctx);
  assert.deepEqual(out, ['4']);
});

test('curseur : colonne calculée de type date', () => {
  const out = run1(`exec sql declare c cursor for select id, d + 1 day from evt order by id;
    exec sql open c; exec sql fetch c into :n, :d; dsply %char(d); exec sql close c;`, 'dcl-s d date; dcl-s n int(10);');
  assert.deepEqual(out, ['2024-03-16', '0']);
});
