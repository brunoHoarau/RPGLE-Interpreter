// SND-MSG : messages vers le joblog, escape (9999), %MSG avec fichiers de messages du contexte, %TARGET(*SELF | *CALLER)
const test = require('node:test');
const assert = require('node:assert/strict');
const { run, runRaw, parse } = require('./helpers');
const NOT_SUPPORTED = /pas encore support/i;

const ctx = () => ({ tables: {}, programs: {}, displays: {}, messageFiles: {
  MYMSGF: { ABC0001: 'MSGID = ABC0001', ABC0002: 'MSGID = ABC0002, &1' },
} });
const lines = (source, context) => runRaw(source, context).filter(l => !l.startsWith('[DSPLY'));

test('message d\'information par défaut', () => {
  assert.deepEqual(lines(`snd-msg 'Hello';`), ['[JOBLOG] *INFO Hello']);
});

test('types *COMP, *DIAG, *NOTIFY ; *STATUS hors joblog', () => {
  assert.deepEqual(lines(`snd-msg *comp 'fini';`), ['[JOBLOG] *COMP fini']);
  assert.deepEqual(lines(`snd-msg *diag 'attention';`), ['[JOBLOG] *DIAG attention']);
  assert.deepEqual(lines(`snd-msg *notify 'note';`), ['[JOBLOG] *NOTIFY CPF9898 note']);
  assert.deepEqual(lines(`snd-msg *status 'en cours';`), ['[STATUS] en cours']);
});

test('texte : expression caractère', () => {
  assert.deepEqual(lines(`dcl-s n int(10) inz(3); snd-msg 'étape ' + %char(n) + ' sur 5';`), ['[JOBLOG] *INFO étape 3 sur 5']);
});

test('*ESCAPE vers l\'appelant : seul le moniteur de l\'appelant l\'intercepte', () => {
  assert.deepEqual(run(`
dcl-pr p end-pr;
monitor;
  p();
on-error 9999;
  dsply 'appelant';
endmon;
return;
dcl-proc p;
  monitor;
    snd-msg *escape 'boom';
  on-error 9999;
    dsply 'procédure';
  endmon;
end-proc;
`), ['appelant']);
});

test('*ESCAPE avec %TARGET(*SELF) : intercepté dans la procédure', () => {
  assert.deepEqual(run(`
monitor;
  snd-msg *escape 'boom' %target(*self);
on-error 9999;
  dsply 'self';
  dsply %status;
endmon;
`), ['self', '9999']);
});

test('*ESCAPE non intercepté : le programme échoue (9999)', () => {
  assert.throws(() => run(`snd-msg *escape 'boom';`), /9999.*boom|boom.*9999/);
  assert.throws(() => run(`monitor; snd-msg *escape 'boom'; on-error 9999; dsply 'x'; endmon;`), /9999/);
});

test('%MSG : fichier de messages du contexte, texte de remplacement', () => {
  assert.deepEqual(lines(`snd-msg %msg('ABC0001' : 'MYMSGF');`, ctx()), ['[JOBLOG] *INFO ABC0001 MSGID = ABC0001']);
  assert.deepEqual(lines(`snd-msg %msg('ABC0002' : 'MYLIB/MYMSGF' : 'Error!');`, ctx()), ['[JOBLOG] *INFO ABC0002 MSGID = ABC0002, Error!']);
  assert.deepEqual(lines(`dcl-s t char(10) inz('Radio'); snd-msg *comp %msg('abc0002' : '*LIBL/mymsgf' : t);`, ctx()), ['[JOBLOG] *COMP ABC0002 MSGID = ABC0002, Radio']);
});

test('%MSG : message ou fichier absent, statut 126, (E)', () => {
  assert.throws(() => run(`snd-msg %msg('ABC0001' : 'NOFILE');`, ctx()), /126/);
  assert.throws(() => run(`snd-msg %msg('ZZZ9999' : 'MYMSGF');`, ctx()), /126/);
  assert.throws(() => run(`snd-msg 'x'; snd-msg %msg('ABC0001' : 'MYMSGF');`), /126/);
  assert.deepEqual(run(`
snd-msg(e) %msg('ZZZ9999' : 'MYMSGF');
dsply %error;
dsply %status;
`, ctx()), ['true', '126']);
});

test('SND-MSG(E) ne retient pas le 9999 de *ESCAPE', () => {
  assert.deepEqual(run(`
monitor;
  snd-msg(e) *escape 'x' %target(*self);
on-error 9999;
  dsply 'escape';
endmon;
`), ['escape']);
});

test('refus explicites', () => {
  assert.throws(() => parse(`snd-msg 'x' %target(*ext);`), NOT_SUPPORTED);
  assert.throws(() => parse(`snd-msg 'x' %target(*caller : 1);`), NOT_SUPPORTED);
  assert.throws(() => parse(`snd-msg 'x' %target(proc);`), NOT_SUPPORTED);
  assert.throws(() => parse(`snd-msg *bidon 'x';`), NOT_SUPPORTED);
  assert.throws(() => parse(`dcl-ds d qualified; a char(2); end-ds; snd-msg %msg('A' : 'F' : d);`), NOT_SUPPORTED);
  assert.throws(() => parse(`snd-msg;`), /message/i);
  assert.throws(() => parse(`dcl-s x char(5); x = %msg('A' : 'F');`), NOT_SUPPORTED);
});

test('messages.json : chargé depuis le dossier de contexte', () => {
  const fs = require('fs');
  const os = require('os');
  const path = require('path');
  const { loadContextFromFolder } = require('../out/context');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'msgf-'));
  fs.writeFileSync(path.join(dir, 'messages.json'), JSON.stringify({ 'mylib/mymsgf': { abc0001: 'Bonjour &1' } }));
  const context = loadContextFromFolder(dir);
  assert.deepEqual(context.messageFiles, { MYMSGF: { ABC0001: 'Bonjour &1' } });
  assert.deepEqual(lines(`snd-msg %msg('ABC0001' : 'MYMSGF' : 'toi');`, context), ['[JOBLOG] *INFO ABC0001 Bonjour toi']);
  fs.writeFileSync(path.join(dir, 'messages.json'), JSON.stringify({ F: { A: 1 } }));
  assert.throws(() => loadContextFromFolder(dir), /texte est attendu/);
});
