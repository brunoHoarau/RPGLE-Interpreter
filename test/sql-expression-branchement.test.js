const test = require('node:test');
const assert = require('node:assert/strict');
const { run, customersContext: ctx } = require('./helpers');

const decl = `dcl-s n varchar(20); dcl-s l int(10);`;

test('SQL SET : fonctions scalaires et concaténation', () => {
  const out = run(`${decl}
    exec sql update customers set name = lower(substr(name, 1, 1)) || upper(substr(name, 2)) where id = 1;
    exec sql select name into :n from customers where id = 1;
    dsply n;`, ctx());
  assert.deepEqual(out, ['dUPONT']);
});

test('SQL VALUES : COALESCE et NULL', () => {
  const out = run(`${decl}
    exec sql insert into customers (id, name) values (9, coalesce(null, 'zoe'));
    exec sql select name into :n from customers where id = 9;
    dsply n;`, ctx());
  assert.deepEqual(out, ['zoe']);
});

test('SQL WHERE : fonctions scalaires, logique ternaire (NULL jamais retenu)', () => {
  const out = run(`${decl}
    exec sql select id into :l from customers where upper(substr(name, 1, 3)) = 'MAR' and length(trim(name)) = 6;
    dsply l;
    exec sql select count(*) into :l from customers where name || null = 'x' or not (balance > 1000);
    dsply l;`, ctx());
  assert.deepEqual(out, ['2', '2']);
});

test('SQL SELECT : expressions dans la liste, alias AS, INTO et curseur', () => {
  const out = run(`${decl} dcl-s m varchar(20);
    exec sql select upper(name) || '!', length(trim(city)) into :n, :l from customers where id = 2;
    dsply n;
    dsply l;
    exec sql declare c cursor for select substr(name, 1, 3) as court, balance * 2 from customers order by id;
    exec sql open c;
    exec sql fetch c into :m, :l;
    dsply m;
    exec sql close c;`, ctx());
  assert.deepEqual(out, ['MARTIN!', '4', 'Dup']);
});

test('SQL SELECT : expression sur colonne non groupée avec agrégat = -122', () => {
  assert.deepEqual(run(`${decl} exec sql select upper(name), count(*) into :n, :l from customers;
dsply %char(sqlcod);`, ctx()), ['-122']);
});

test('SQL SET avec CASE : le = des WHEN ne coupe pas l\'affectation', () => {
  const out = run(`${decl}
    exec sql update customers set name = case when id = 1 then 'premier' else name end, city = 'X' where id <= 2;
    exec sql select name into :n from customers where id = 1;
    dsply n;
    exec sql select name into :n from customers where id = 2;
    dsply n;`, ctx());
  assert.deepEqual(out, ['premier', 'Martin']);
});

test('SQL SELECT avec CASE dans la liste', () => {
  const out = run(`${decl}
    exec sql select case when balance > 1000 then 'riche' else 'ok' end into :n from customers where id = 1;
    dsply n;`, ctx());
  assert.deepEqual(out, ['riche']);
});

test('SQL ORDER BY sur expression et sur alias calculé ; NULLS FIRST refusé', () => {
  const out = run(`${decl}
    exec sql select name into :n from customers order by length(name) desc, name fetch first 1 row only;
    dsply n;
    exec sql select substr(name, 2) as fin into :n from customers order by fin fetch first 1 row only;
    dsply n;`, ctx());
  assert.deepEqual(out, ['Bernard', 'artin']);
  assert.throws(() => run(`${decl} exec sql select name into :n from customers order by name nulls first fetch first 1 row only;`, ctx()), /pas encore support/i);
});

test('SQL SELECT * mêlé à des expressions : colonnes dans l\'ordre, puis les calculées', () => {
  const out = run(`${decl} dcl-s c varchar(20); dcl-s b packed(9:2);
    exec sql declare k cursor for select *, upper(name) as maj from customers where id = 2;
    exec sql open k;
    exec sql fetch k into :l, :n, :c, :b, :c;
    dsply n;
    dsply c;`, ctx());
  assert.deepEqual(out, ['Martin', 'MARTIN']);
});
