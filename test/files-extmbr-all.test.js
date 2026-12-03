// Files : EXTMBR('*ALL') et EXTMBR(variable) avec USROPN
const test = require('node:test');
const assert = require('node:assert/strict');
const { run, parse } = require('./helpers');
const NOT_SUPPORTED = /pas encore support/i;

const COLS = [{ name: 'ID', type: 'packed(3:0)' }, { name: 'LIB', type: 'char(5)' }];
function ctx() {
  const m1 = [{ ID: 1, LIB: 'a1' }];
  const m2 = [];
  const m3 = [{ ID: 1, LIB: 'c1' }, { ID: 2, LIB: 'c2' }];
  return { programs: {}, tables: {
    T: { columns: COLS, data: m1, members: { MBR1: m1, MBR2: m2, MBR3: m3 } },
    U: { columns: COLS, data: [{ ID: 9, LIB: 'u' }] },
  } };
}
const F = (kw, name = 't') => `dcl-f ${name} rename(${name}f:rt) ${kw};\n`;
const INFDS = `dcl-ds info; mbr char(10) pos(129); end-ds;\n`;

test('*ALL : READ traverse les membres dans l\'ordre, saute les vides, %EOF à la fin seulement', () => {
  const prog = F("extmbr('*ALL')") + `read rt; dow not %eof(t); dsply lib; read rt; enddo; dsply 'fin';`;
  assert.deepEqual(run(prog, ctx()), ['a1', 'c1', 'c2', 'fin']);
});

test('*ALL : READP remonte d\'un membre à l\'autre', () => {
  assert.deepEqual(run(F("extmbr('*ALL')") + `read rt; read rt; readp rt; dsply lib;`, ctx()), ['a1']);
});

test('*ALL : tous les membres vides = %EOF au premier READ', () => {
  const c = ctx();
  c.tables.T.members = { E1: [], E2: [] };
  c.tables.T.data = c.tables.T.members.E1;
  assert.deepEqual(run(F("extmbr('*ALL')") + `read rt; dsply %char(%eof(t));`, c), ['1']);
});

test('INFDS POS(129) : nom du membre de l\'enregistrement lu', () => {
  const prog = `dcl-f t rename(tf:rt) extmbr('*ALL') infds(info);\n` + INFDS + `read rt; dow not %eof(t); dsply %trim(mbr); read rt; enddo;`;
  assert.deepEqual(run(prog, ctx()), ['MBR1', 'MBR3', 'MBR3']);
  assert.deepEqual(run(`dcl-f t rename(tf:rt) extmbr('MBR3') infds(info);\n` + INFDS + `read rt; dsply %trim(mbr);`, ctx()), ['MBR3']);
  assert.deepEqual(run(`dcl-f u rename(uf:ru) infds(info);\n` + INFDS + `read ru; dsply %trim(mbr);`, ctx()), ['U']);
  assert.throws(() => parse(`dcl-f ecran workstn infds(i); dcl-ds i; m char(10) pos(129); end-ds;`), NOT_SUPPORTED);
});

test('*ALL : UPDATE modifie l\'enregistrement du membre', () => {
  const c = ctx();
  run(F("extmbr('*ALL') usage(*update)") + `read rt; read rt; lib = 'zz'; update rt;`, c);
  assert.equal(c.tables.T.members.MBR3[0].LIB, 'zz');
});

test('*ALL : accès par clé et écriture refusés', () => {
  assert.throws(() => parse(F("extmbr('*ALL') keyed")), NOT_SUPPORTED);
  for (const op of ['write rt', 'delete rt', 'setll 1 t', 'setgt 1 t', 'chain 1 t']) {
    assert.throws(() => run(F("extmbr('*ALL') usage(*update:*output:*delete)") + op + ';', ctx()), /EXTMBR\('\*ALL'\) ne permet que READ, READP et UPDATE/, op);
  }
});

test('EXTMBR(variable) : exige USROPN ; le membre est lu à chaque OPEN', () => {
  assert.throws(() => parse('dcl-f t extmbr(nm);'), /EXTMBR\(variable\) exige USROPN/);
  const prog = `dcl-s nm char(10);\n` + F('extmbr(nm) usropn') +
    `nm = 'MBR3'; open t; read rt; dsply lib; close t;
nm = 'MBR1'; open t; read rt; dsply lib; close t;
nm = '*ALL'; open t; read rt; read rt; dsply lib; close t;
nm = '*FIRST'; open t; read rt; dsply lib; close t;`;
  assert.deepEqual(run(prog, ctx()), ['c1', 'a1', 'c1', 'a1']);
});

test('EXTMBR(variable) : modifier la variable après OPEN est sans effet', () => {
  const prog = `dcl-s nm char(10) inz('MBR1');\n` + F('extmbr(nm) usropn') + `open t; nm = 'MBR3'; read rt; dsply lib;`;
  assert.deepEqual(run(prog, ctx()), ['a1']);
});

test('EXTMBR(variable) : membre inconnu = statut 01217, nom vide, table sans membres', () => {
  const pre = `dcl-s nm char(10);\n`;
  assert.deepEqual(run(pre + F('extmbr(nm) usropn') + `nm = 'NOPE'; open(e) t; dsply %char(%status(t)); dsply %char(%error);`, ctx()), ['1217', '1']);
  assert.throws(() => run(pre + F('extmbr(nm) usropn') + `open t;`, ctx()), /nom de membre vide/);
  assert.deepEqual(run(pre + F('extmbr(nm) usropn', 'u') + `nm = 'X'; open(e) u; dsply %char(%status(u));`, ctx()), ['1217']);
  assert.throws(() => run(F('extmbr(absente) usropn') + `open t;`, ctx()), /ABSENTE/i);
  assert.throws(() => run(`dcl-s nm char(10) inz('*ALL');\n` + F('extmbr(nm) usropn keyed') + `open t;`, { ...ctx(), tables: { T: { ...ctx().tables.T, keys: ['ID'] } } }), /\*ALL.*KEYED|KEYED.*\*ALL/);
});

test('EXTMBR(variable) : hérité par LIKEFILE', () => {
  const prog = `dcl-s nm char(10) inz('MBR3');\ndcl-f modele template extdesc('T') extmbr(nm) usropn;\ndcl-ds r likerec(f.tf);\n` +
    `dcl-f f likefile(modele) extfile('T') usropn; open f; read f r; dsply r.lib;`;
  assert.deepEqual(run(prog, ctx()), ['c1']);
});
