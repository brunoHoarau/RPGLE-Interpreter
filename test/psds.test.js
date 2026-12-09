// *PSDS : structure de données d'état du programme (dcl-ds ... psds)
const test = require('node:test');
const assert = require('node:assert/strict');
const { run, parse } = require('./helpers');

const NOT_SUPPORTED = /pas encore support/i;
const sources = map => ({ resolveProgram: name => (map[name] ? { source: map[name], path: `${name}.rpgle` } : undefined) });
const ENV = ['IBMI_JOB_NAME', 'IBMI_JOB_USER', 'IBMI_JOB_NUMBER', 'IBMI_PGM_LIB'];
const withEnv = (values, fn) => {
  const saved = ENV.map(k => process.env[k]);
  Object.assign(process.env, values);
  try { return fn(); } finally { ENV.forEach((k, i) => { if (saved[i] === undefined) delete process.env[k]; else process.env[k] = saved[i]; }); }
};

const FULL = `
dcl-ds info psds;
  pgm *proc;
  st *status;
  rtn *routine;
  nbp *parms;
  lib char(10) pos(81);
  jname char(10) pos(244);
  juser char(10) pos(254);
  jnum zoned(6:0) pos(264);
  sdate zoned(6:0) pos(276);
  stime zoned(6:0) pos(282);
  sfile char(10) pos(304);
  slib char(10) pos(314);
  smem char(10) pos(324);
  pname char(10) pos(334);
  modn char(10) pos(344);
  cuser char(10) pos(358);
end-ds;
`;

test('PSDS : valeurs par défaut réalistes', () => {
  const clock = () => new Date(2026, 2, 4, 14, 5, 9);
  const out = run(`${FULL}
dsply %trim(pgm); dsply st; dsply rtn; dsply nbp; dsply %trim(lib); dsply %trim(jname); dsply %trim(juser);
dsply jnum; dsply sdate; dsply stime; dsply %trim(sfile); dsply %trim(slib); dsply %trim(smem); dsply %trim(pname); dsply %trim(modn); dsply %trim(cuser);
return;`, undefined, { clock, jobContext: { programName: 'monpgm' } });
  assert.deepEqual(out, ['MONPGM', '0', '*DETC', '0', 'QGPL', 'QDFTJOBD', 'QUSER', '100001', '40326', '140509',
    'QRPGLESRC', 'QGPL', 'MONPGM', 'MONPGM', 'MONPGM', 'QUSER']);
});

test('PSDS : *PROC vaut le nom du programme appelé (fichier source), *PARMS le nombre d\'arguments', () => {
  const callee = `
ctl-opt dftactgrp(*no);
dcl-pi *n; a char(1) const; b char(1) const; end-pi;
dcl-ds info psds; pgm *proc; nbp *parms; end-ds;
dsply (%trim(pgm) + ' ' + %char(nbp));
return;`;
  const out = run(`
dcl-pr SOUSPGM extpgm('SOUSPGM'); a char(1) const; b char(1) const; end-pr;
SOUSPGM('x' : 'y');
return;`, undefined, sources({ SOUSPGM: callee }));
  assert.deepEqual(out, ['SOUSPGM 2']);
});

test('PSDS : jobContext prioritaire, tronqué et en majuscules', () => {
  const out = run(`${FULL}
dsply %trim(jname); dsply %trim(juser); dsply jnum; dsply %trim(lib); dsply %trim(sfile); dsply %trim(slib); dsply %trim(smem); dsply %trim(cuser); return;`, undefined,
  { jobContext: { jobName: 'job_tres_long_nom', jobUser: 'bob', jobNumber: 42, programLibrary: 'mylib', sourceFile: 'src', sourceLibrary: 'srclib', sourceMember: 'mem', currentUser: 'carl' } });
  assert.deepEqual(out, ['JOB_TRES_L', 'BOB', '42', 'MYLIB', 'SRC', 'SRCLIB', 'MEM', 'CARL']);
});

test('PSDS : variables d\'environnement, derrière jobContext', () => {
  const src = `${FULL} dsply %trim(jname); dsply %trim(juser); dsply jnum; dsply %trim(lib); dsply %trim(cuser); return;`;
  const env = { IBMI_JOB_NAME: 'envjob', IBMI_JOB_USER: 'envuser', IBMI_JOB_NUMBER: '777', IBMI_PGM_LIB: 'envlib' };
  assert.deepEqual(withEnv(env, () => run(src)), ['ENVJOB', 'ENVUSER', '777', 'ENVLIB', 'ENVUSER']);
  assert.deepEqual(withEnv(env, () => run(src, undefined, { jobContext: { jobName: 'ctx' } })), ['CTX', 'ENVUSER', '777', 'ENVLIB', 'ENVUSER']);
});

test('PSDS : *STATUS et statut précédent après un MONITOR qui attrape une erreur', () => {
  const out = run(`
dcl-s n packed(5:0);
dcl-s z packed(5:0) inz(0);
dcl-ds info psds; st *status; prev zoned(5:0) pos(16); end-ds;
dsply st;
monitor;
  n = 1 / z;
on-error;
  dsply st;
  dsply prev;
endmon;
return;`);
  assert.deepEqual(out, ['0', '102', '0']);
});

test('PSDS : le statut précédent devient l\'ancien statut', () => {
  const out = run(`
dcl-s n packed(5:0);
dcl-s z packed(5:0) inz(0);
dcl-ds info psds; st *status; prev zoned(5:0) pos(16); end-ds;
monitor; n = 1 / z; on-error; endmon;
monitor; n = %int('x'); on-error; endmon;
dsply st; dsply prev;
return;`);
  assert.equal(out[1], '102');
  assert.notEqual(out[0], '102');
});

test('PSDS : *ROUTINE vaut le nom de la procédure en cours', () => {
  const out = run(`
dcl-ds info psds; rtn *routine; end-ds;
dcl-proc quoi;
  dcl-pi *n char(8); end-pi;
  return info.rtn;
end-proc;
dcl-proc quoi2 export; dcl-pi *n char(8); end-pi; return rtn; end-proc;
dsply rtn;
dsply quoi2();
return;`);
  assert.deepEqual(out, ['*DETC', 'QUOI2']);
});

test('PSDS qualifiée : nom.zone', () => {
  const out = run(`
dcl-ds info psds qualified; pgm *proc; end-ds;
dsply %trim(info.pgm);
return;`, undefined, { jobContext: { programName: 'qpg' } });
  assert.deepEqual(out, ['QPG']);
});

test('PSDS : zone écrite, écrasée au rafraîchissement du statut', () => {
  const out = run(`
dcl-s n packed(5:0);
dcl-s z packed(5:0) inz(0);
dcl-ds info psds; st *status; end-ds;
st = 5;
dsply st;
monitor; n = 1 / z; on-error; endmon;
dsply st;
return;`);
  assert.deepEqual(out, ['5', '102']);
});

test('PSDS : positions inconnues ou mauvais type refusés', () => {
  assert.throws(() => parse(`dcl-ds i psds; x char(10) pos(21); end-ds;`), NOT_SUPPORTED);
  assert.throws(() => parse(`dcl-ds i psds; x char(10) pos(40); end-ds;`), /PSDS/);
  assert.throws(() => parse(`dcl-ds i psds; x char(8) pos(81); end-ds;`), NOT_SUPPORTED);
  assert.throws(() => parse(`dcl-ds i psds; x zoned(5:0) pos(244); end-ds;`), NOT_SUPPORTED);
  assert.throws(() => parse(`dcl-ds i psds; x char(10); end-ds;`), NOT_SUPPORTED);
  assert.throws(() => parse(`dcl-ds i psds; x *file; end-ds;`), NOT_SUPPORTED);
  assert.throws(() => parse(`dcl-ds i psds; x *proc pos(2); end-ds;`), NOT_SUPPORTED);
});

test('PSDS : deux PSDS refusées', () => {
  assert.throws(() => parse(`dcl-ds a psds; x *proc; end-ds; dcl-ds b psds; y *proc; end-ds;`), /PSDS/);
});

test('PSDS : dans une procédure, refusée', () => {
  assert.throws(() => parse(`dcl-proc p; dcl-pi *n; end-pi; dcl-ds a psds; x *proc; end-ds; end-proc;`), NOT_SUPPORTED);
});

test('PSDS : combinée à LIKEDS, DIM ou LEN, refusée', () => {
  assert.throws(() => parse(`dcl-ds t template; a char(1); end-ds; dcl-ds a psds likeds(t);`), NOT_SUPPORTED);
  assert.throws(() => parse(`dcl-ds a psds len(429); x *proc; end-ds;`), NOT_SUPPORTED);
});
