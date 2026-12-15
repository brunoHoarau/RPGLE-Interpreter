// Data areas : verrous partagés dans le job (432) et verrou posé par un autre job (431, dataAreaLocks du contexte)
const test = require('node:test');
const assert = require('node:assert/strict');
const { run } = require('./helpers');

const ctx = (dataAreas, dataAreaLocks) => ({ tables: {}, programs: {}, displays: {}, dataAreas, dataAreaLocks });
const sources = map => ({ resolveProgram: name => (map[name] ? { source: map[name], path: `${name}.rpgle` } : undefined) });
const PR = `dcl-pr appele extpgm('APPELE'); end-pr;`;

test('431 : IN *LOCK sur une data area verrouillée par un autre job (dataAreaLocks)', () => {
  assert.throws(() => run(`dcl-s v char(3) dtaara('CPT'); in *lock v;`, ctx({ CPT: 'abc' }, { CPT: 'JOB2' })), /JOB2.*431/);
});

test('431 : interceptable par (E), la data area n\'est pas lue', () => {
  assert.deepEqual(run(`
dcl-s v char(3) dtaara('CPT') inz('xyz');
in(e) *lock v;
dsply %status;
dsply v;
`, ctx({ CPT: 'abc' }, { CPT: 'JOB2' })), ['431', 'xyz']);
});

test('432 : le programme appelé ne peut pas verrouiller la data area verrouillée par son appelant', () => {
  const callee = `dcl-s v char(3) dtaara('CPT'); in(e) *lock v; dsply %status; *inlr = *on;`;
  assert.deepEqual(run(`${PR}
dcl-s v char(3) dtaara('CPT');
in *lock v;
appele();
*inlr = *on;
`, ctx({ CPT: 'abc' }), sources({ APPELE: callee })), ['432']);
});

test('le verrou est libéré par UNLOCK : le programme appelé peut alors verrouiller', () => {
  const callee = `dcl-s v char(3) dtaara('CPT'); in(e) *lock v; dsply %status; *inlr = *on;`;
  assert.deepEqual(run(`${PR}
dcl-s v char(3) dtaara('CPT');
in *lock v;
unlock v;
appele();
*inlr = *on;
`, ctx({ CPT: 'abc' }), sources({ APPELE: callee })), ['0']);
});

test('le verrou est libéré par OUT sans *LOCK', () => {
  const callee = `dcl-s v char(3) dtaara('CPT'); in(e) *lock v; dsply %status; *inlr = *on;`;
  assert.deepEqual(run(`${PR}
dcl-s v char(3) dtaara('CPT');
in *lock v;
out v;
appele();
*inlr = *on;
`, ctx({ CPT: 'abc' }), sources({ APPELE: callee })), ['0']);
});

test('fin du programme appelé : son verrou est libéré pour l\'appelant', () => {
  const callee = `dcl-s v char(3) dtaara('CPT'); in *lock v; *inlr = *on;`;
  assert.deepEqual(run(`${PR}
dcl-s v char(3) dtaara('CPT');
appele();
in(e) *lock v;
dsply %status;
*inlr = *on;
`, ctx({ CPT: 'abc' }), sources({ APPELE: callee })), ['0']);
});

test('IN sans *LOCK sur une data area verrouillée ailleurs : refusé (comportement non documenté)', () => {
  assert.throws(() => run(`dcl-s v char(3) dtaara('CPT'); in v;`, ctx({ CPT: 'abc' }, { CPT: 'JOB2' })), /non document/);
});

test('IN *LOCK répété par le même programme : permis', () => {
  assert.deepEqual(run(`
dcl-s v char(3) dtaara('CPT');
in *lock v;
in(e) *lock v;
dsply %status;
`, ctx({ CPT: 'abc' })), ['0']);
});
