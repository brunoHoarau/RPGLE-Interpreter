// SQL embarqué : DECLARE CURSOR, OPEN, FETCH, CLOSE (résultat figé à l'OPEN, ORDER BY, FETCH FIRST)
const test = require('node:test');
const assert = require('node:assert/strict');
const { run, customersContext } = require('./helpers');

const HEAD = `dcl-s id int(10);\ndcl-s nm char(20);\n`;
const LOOP = `exec sql fetch c1 into :id, :nm;\ndow sqlcod = 0;\n  dsply %trim(nm);\n  exec sql fetch c1 into :id, :nm;\nenddo;\n`;
const cursor = (select, extra = '') => HEAD + `exec sql declare c1 cursor ${extra} for ${select};\nexec sql open c1;\n`;

test('curseur : lecture en boucle jusqu\'à SQLCOD 100', () => {
  const prog = cursor('select id, name from customers') + LOOP + `dsply %char(sqlcod); dsply sqlstt;\nexec sql close c1;`;
  assert.deepEqual(run(prog, customersContext()), ['Dupont', 'Martin', 'Bernard', '100', '02000']);
});

test('curseur : formes de FETCH, WITH HOLD, FOR READ ONLY', () => {
  const prog = cursor('select id, name from customers for read only', 'with hold') +
    `exec sql fetch next from c1 into :id, :nm; dsply %trim(nm);
exec sql fetch from c1 into :id, :nm; dsply %trim(nm);
exec sql fetch c1 into :id, :nm; dsply %trim(nm);`;
  assert.deepEqual(run(prog, customersContext()), ['Dupont', 'Martin', 'Bernard']);
});

test('curseur : OPTIMIZE FOR n ROWS et WITH isolation en fin de SELECT (DB2 for i), FOR READ ONLY', () => {
  const prog = cursor('select id, name from customers order by id for read only optimize for 10 rows with nc') + LOOP;
  assert.deepEqual(run(prog, customersContext()), ['Dupont', 'Martin', 'Bernard']);
  assert.throws(() => run(HEAD + `exec sql declare c1 cursor for select id from customers for update of name optimize for 5 rows;`, customersContext()), /FOR UPDATE.*pas encore support/i);
});

test('curseur : DECLARE lu à la compilation, utilisable dans une procédure appelée plusieurs fois', () => {
  const prog = HEAD + `dcl-proc lire;
  exec sql declare c2 cursor for select name from customers where id = 2;
  exec sql open c2;
  exec sql fetch c2 into :nm;
  dsply %trim(nm);
  exec sql close c2;
end-proc;
lire(); lire();`;
  assert.deepEqual(run(prog, customersContext()), ['Martin', 'Martin']);
});

test('ORDER BY : asc, desc, plusieurs colonnes, numéro de colonne', () => {
  const sel = order => cursor(`select id, name from customers ${order}`) + LOOP;
  assert.deepEqual(run(sel('order by name desc'), customersContext()), ['Martin', 'Dupont', 'Bernard']);
  assert.deepEqual(run(sel('order by name'), customersContext()), ['Bernard', 'Dupont', 'Martin']);
  assert.deepEqual(run(sel('order by city, name'), customersContext()), ['Martin', 'Bernard', 'Dupont']);
  assert.deepEqual(run(sel('order by 2 desc'), customersContext()), ['Martin', 'Dupont', 'Bernard']);
  assert.deepEqual(run(sel('order by balance desc'), customersContext()), ['Dupont', 'Bernard', 'Martin']);
});

test('ORDER BY : ordre EBCDIC (minuscules avant majuscules avant chiffres) et NULL en dernier', () => {
  const ctx = customersContext();
  ctx.tables.CUSTOMERS.data = [{ ID: 1, NAME: 'b1', CITY: null }, { ID: 2, NAME: 'B1', CITY: 'x' }, { ID: 3, NAME: '1b', CITY: 'y' }, { ID: 4, NAME: 'a1', CITY: 'z' }];
  const out = run(cursor('select id, name from customers order by name') + LOOP, ctx);
  assert.deepEqual(out, ['a1', 'b1', 'B1', '1b']);
  const nulls = run(cursor('select id, name from customers order by city') + LOOP, ctx);
  assert.deepEqual(nulls, ['B1', '1b', 'a1', 'b1']);   // x y z puis NULL
});

test('FETCH FIRST n ROWS ONLY', () => {
  assert.deepEqual(run(cursor('select id, name from customers order by name desc fetch first 2 rows only') + LOOP, customersContext()), ['Martin', 'Dupont']);
  assert.deepEqual(run(cursor('select id, name from customers fetch first row only') + LOOP, customersContext()), ['Dupont']);
});

test('variables hôtes du curseur : valeur à l\'OPEN, pas après', () => {
  const prog = HEAD + `dcl-s mini int(10) inz(1);
exec sql declare c1 cursor for select id, name from customers where id > :mini;
exec sql open c1;
mini = 99;
${LOOP}`;
  assert.deepEqual(run(prog, customersContext()), ['Martin', 'Bernard']);
});

test('résultat figé à l\'OPEN : les modifications suivantes de la table ne sont pas vues', () => {
  const prog = cursor('select id, name from customers') + `exec sql delete from customers where id = 2;
exec sql insert into customers (id, name) values (9, 'Nouveau');
${LOOP}`;
  assert.deepEqual(run(prog, customersContext()), ['Dupont', 'Martin', 'Bernard']);
});

test('FETCH dans une structure de données (sous-zones dans l\'ordre des colonnes)', () => {
  const prog = `dcl-ds r qualified; id int(10); nom char(20); end-ds;
exec sql declare c1 cursor for select id, name from customers order by id desc;
exec sql open c1;
exec sql fetch c1 into :r; dsply %char(r.id); dsply %trim(r.nom);`;
  assert.deepEqual(run(prog, customersContext()), ['3', 'Bernard']);
});

test('cycle de vie : FETCH ou CLOSE sans OPEN (-501), OPEN deux fois (-502), réouverture après CLOSE', () => {
  const head = HEAD + `exec sql declare c1 cursor for select id, name from customers;\n`;
  assert.deepEqual(run(head + `exec sql fetch c1 into :id, :nm; dsply %char(sqlcod); dsply sqlstt;`, customersContext()), ['-501', '24501']);
  assert.deepEqual(run(head + `exec sql close c1; dsply %char(sqlcod);`, customersContext()), ['-501']);
  assert.deepEqual(run(head + `exec sql open c1; exec sql open c1; dsply %char(sqlcod); dsply sqlstt;`, customersContext()), ['-502', '24502']);
  const rouvre = head + `exec sql open c1; exec sql fetch c1 into :id, :nm; exec sql close c1;
exec sql fetch c1 into :id, :nm; dsply %char(sqlcod);
exec sql open c1; exec sql fetch c1 into :id, :nm; dsply %trim(nm);`;
  assert.deepEqual(run(rouvre, customersContext()), ['-501', 'Dupont']);
});

test('FETCH : nombre de variables différent du nombre de colonnes (-313), NULL sans indicateur (-305)', () => {
  assert.deepEqual(run(cursor('select id, name from customers') + `exec sql fetch c1 into :id; dsply %char(sqlcod);`, customersContext()), ['-313']);
  const ctx = customersContext();
  ctx.tables.CUSTOMERS.data[0].NAME = null;
  assert.deepEqual(run(cursor('select id, name from customers') + `exec sql fetch c1 into :id, :nm; dsply %char(sqlcod);`, ctx), ['-305']);
});

test('erreur SQL à l\'OPEN (table inconnue) : curseur reste fermé', () => {
  const prog = HEAD + `exec sql declare c1 cursor for select id from absente;
exec sql open c1; dsply %char(sqlcod);
exec sql fetch c1 into :id; dsply %char(sqlcod);`;
  const out = run(prog, customersContext());
  assert.equal(Number(out[0]) < 0, true);
  assert.equal(out[1], '-501');
});

test('refus : curseur non déclaré ou déclaré deux fois, SCROLL, FOR UPDATE, FETCH PRIOR…, INTO dans le curseur', () => {
  const decl = `exec sql declare c1 cursor for select id from customers;\n`;
  assert.throws(() => run(HEAD + `exec sql open absent;`, customersContext()), /curseur ABSENT non déclaré/i);
  assert.throws(() => run(HEAD + decl + decl, customersContext()), /curseur C1 déclaré deux fois/i);
  assert.throws(() => run(HEAD + `exec sql declare c1 scroll cursor for select id from customers;`, customersContext()), /SCROLL.*pas encore support/i);
  assert.throws(() => run(HEAD + `exec sql declare c1 cursor for select id from customers for update of name;`, customersContext()), /FOR UPDATE.*pas encore support/i);
  for (const form of ['prior from', 'first from', 'last from', 'absolute 2 from', 'relative 1 from', 'current from']) {
    assert.throws(() => run(HEAD + decl + `exec sql open c1; exec sql fetch ${form} c1 into :id;`, customersContext()), /FETCH.*pas encore support/i, form);
  }
  assert.throws(() => run(HEAD + `exec sql declare c1 cursor for select id into :id from customers;`, customersContext()), /INTO.*curseur/i);
});

test('FETCH : la cible doit être modifiable (analyse)', () => {
  assert.throws(() => run(`dcl-c k 5;\nexec sql declare c1 cursor for select id from customers;\nexec sql open c1; exec sql fetch c1 into :k;`, customersContext()));
});
