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
