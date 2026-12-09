// Ecrans : INFDS d'un fichier WORKSTN (statut, opération, format, touche AID) et %STATUS(fichier écran)
const test = require('node:test');
const assert = require('node:assert/strict');
const { runScreens, displaysFrom, parse } = require('./helpers');
const NOT_SUPPORTED = /pas encore support/i;

const F = (name, type, row, col, usage = 'B') => ({ name, usage, type, row, col });
const ECRANS = () => displaysFrom({ ECRAN: { keys: { CA03: '03' }, formats: {
  FMT01: { fields: [F('CODE', 'char(6)', 3, 10)] },
  SFL1: { subfile: { nextChanged: '67' }, fields: [F('OPT', 'char(1)', 6, 3), F('LIB', 'char(10)', 6, 7, 'O')] },
  CTL1: { control: { subfile: 'SFL1', size: 2, page: 2, display: '32', displayControl: 'N31', clear: '31' }, overlay: true, fields: [] },
} } });
const HEAD = `dcl-f ecran workstn sfile(sfl1:rrn1) infds(info);
dcl-s rrn1 packed(4:0);
dcl-ds info;
  fichier *file;
  statut *status;
  codeop *opcode;
  routine *routine;
  format *record;
  touche char(1) pos(369);
end-ds;
`;

test('INFDS écran : touche AID (F3 = x\'33\', ENTER = x\'F1\')', () => {
  const f3 = runScreens(HEAD + `exfmt fmt01; dsply touche;`, ECRANS(), [{ format: 'FMT01', key: 'F3' }]);
  assert.deepEqual(f3.output, ['3']);
  const enter = runScreens(HEAD + `exfmt fmt01; dsply touche;`, ECRANS(), [{ format: 'FMT01' }]);
  assert.deepEqual(enter.output, ['ñ']);
});

test('INFDS écran : fichier, statut, opération et format après EXFMT', () => {
  const { output } = runScreens(HEAD + `exfmt fmt01; dsply fichier; dsply %char(statut); dsply '[' + codeop + ']'; dsply format;
dsply %char(%status(ecran));`, ECRANS(), [{ format: 'FMT01' }]);
  assert.deepEqual(output, ['ECRAN', '0', '[EXFMTR]', 'FMT01', '0']);
});

test('INFDS écran : WRITE sur sous-fichier plein = statut 00013 (%EOF), READC fin = 00011, CHAIN absent = 00012', () => {
  const { output } = runScreens(HEAD + `
*in31 = *on; write ctl1; *in31 = *off;
rrn1 = 1; write sfl1; dsply %char(statut);
rrn1 = 2; write sfl1; dsply %char(statut);
rrn1 = 3; write sfl1; dsply %char(statut); dsply %char(%status(ecran));
chain 9 sfl1; dsply %char(statut);
readc sfl1; readc sfl1; readc sfl1; dsply %char(statut); dsply '[' + codeop + ']';`, ECRANS(), []);
  assert.deepEqual(output, ['0', '0', '13', '13', '12', '11', '[READCR]']);
});

test('INFDS écran : positions écran non supportées refusées', () => {
  for (const pos of [376, 378]) {
    assert.throws(() => parse(`dcl-f ecran workstn infds(i); dcl-ds i; x char(2) pos(${pos}); end-ds;`), NOT_SUPPORTED, String(pos));
  }
  // la touche AID n'existe que sur un fichier écran
  assert.throws(() => parse(`dcl-f client infds(i); dcl-ds i; x char(1) pos(369); end-ds;`), NOT_SUPPORTED);
});

test('INFDS écran : POS(370) position du curseur (ligne, colonne ; 65 66 = AB) fournie par le scénario', () => {
  const prog = HEAD.replace("touche char(1) pos(369);", "curseur char(2) pos(370);") +
    `exfmt fmt01; if curseur = 'AB'; dsply 'ok'; endif;`;
  assert.deepEqual(runScreens(prog, ECRANS(), [{ format: 'FMT01', cursor: { row: 65, col: 66 } }]).output, ['ok']);
});

test('INFDS écran : POS(370) sans position dans le scénario = erreur explicite', () => {
  const prog = HEAD.replace("touche char(1) pos(369);", "curseur char(2) pos(370);") + `exfmt fmt01;`;
  assert.throws(() => runScreens(prog, ECRANS(), [{ format: 'FMT01' }]), /curseur/i);
});

test('INFDS écran : POS(370) refusé hors fichier écran ou avec un autre type', () => {
  assert.throws(() => parse(`dcl-f client infds(i); dcl-ds i; x char(2) pos(370); end-ds;`), NOT_SUPPORTED);
  assert.throws(() => parse(`dcl-f ecran workstn infds(i); dcl-ds i; x char(3) pos(370); end-ds;`), NOT_SUPPORTED);
});

const SFL_HEAD = HEAD.replace("touche char(1) pos(369);", "nbr int(5) pos(380);");

test('INFDS écran : POS(380) nombre d enregistrements du sous-fichier après EXFMT du contrôle', () => {
  const prog = SFL_HEAD + `*in31 = *on; write ctl1; *in31 = *off;
rrn1 = 1; lib = 'A'; write sfl1;
rrn1 = 2; lib = 'B'; write sfl1;
exfmt ctl1; dsply nbr;`;
  assert.deepEqual(runScreens(prog, ECRANS(), [{ format: 'CTL1' }]).output, ['2']);
});

test('INFDS écran : POS(380) sans sous-fichier dans le format lu = erreur explicite', () => {
  assert.throws(() => runScreens(SFL_HEAD + 'exfmt fmt01;', ECRANS(), [{ format: 'FMT01' }]), /POS(380)|sous-fichier/i);
});

test('INFDS écran : POS(380) exige INT(5) et un fichier écran', () => {
  assert.throws(() => parse('dcl-f ecran workstn infds(i); dcl-ds i; x int(10) pos(380); end-ds;'), NOT_SUPPORTED);
  assert.throws(() => parse('dcl-f client infds(i); dcl-ds i; x int(5) pos(380); end-ds;'), NOT_SUPPORTED);
});
