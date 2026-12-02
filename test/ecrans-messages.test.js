// Ecrans : ERRMSG (message d'erreur du format, conditionné par indicateur) : modèle, simulateur et import DDS
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { runScreens, displaysFrom } = require('./helpers');
const { importDds } = require(path.join(__dirname, '..', 'out', 'dds', 'convert'));

const F = (name, type, row, col, usage = 'B') => ({ name, usage, type, row, col });
const ECRANS = errorMessages => displaysFrom({ ECRAN: { formats: {
  FMT01: { fields: [F('CODE', 'char(6)', 3, 10)], errorMessages },
} } });
const PROG = `dcl-f ecran workstn;
*in51 = *on;
exfmt fmt01;`;

test('ERRMSG : message affiché quand son indicateur est à 1 (Screen.errors)', () => {
  const { shown } = runScreens(PROG, ECRANS([{ text: 'Code inconnu', if: '51' }]), [{ format: 'FMT01' }]);
  assert.deepEqual(shown[0].errors, ['Code inconnu']);
});

test('ERRMSG : indicateur à 0 ou condition N : pas de message ; sans condition : toujours', () => {
  const off = runScreens(PROG, ECRANS([{ text: 'A', if: '52' }, { text: 'B', if: 'N51' }]), [{ format: 'FMT01' }]);
  assert.equal(off.shown[0].errors, undefined);
  const always = runScreens(PROG, ECRANS([{ text: 'A' }]), [{ format: 'FMT01' }]);
  assert.deepEqual(always.shown[0].errors, ['A']);
});

test('ERRMSG : plusieurs messages actifs, dans l\'ordre de déclaration', () => {
  const { shown } = runScreens(PROG, ECRANS([{ text: 'Un', if: '51' }, { text: 'Deux', if: '52' }, { text: 'Trois', if: '51' }]), [{ format: 'FMT01' }]);
  assert.deepEqual(shown[0].errors, ['Un', 'Trois']);
});

test('ERRMSG : le message ne bloque pas la lecture, les zones reviennent normalement', () => {
  const { output } = runScreens(PROG + ` dsply code;`, ECRANS([{ text: 'Code inconnu', if: '51' }]), [{ format: 'FMT01', fields: { CODE: 'ABC' } }]);
  assert.deepEqual(output, ['ABC']);
});

test('ERRMSG : modèle invalide refusé (texte absent, condition mal formée)', () => {
  assert.throws(() => ECRANS([{ if: '51' }]), /errorMessages/);
  assert.throws(() => ECRANS([{ text: 'x', if: 'zz' }]), /if/);
  assert.throws(() => ECRANS('x'), /errorMessages/);
});

const L = o => '     A ' + (o.cond || []).map(x => x.padStart(3)).join('').padEnd(9) + (o.rec ? 'R' : ' ') + ' ' +
  (o.name || '').padEnd(10) + ' ' + ' '.repeat(5) + ' ' + '  ' + ' ' + '   ' + '   ' + (o.area || '');
const imp = (...lines) => importDds(lines.join('\n'), 'ECR', () => undefined, 'ecr.dspf').ECR.formats;

test('DDS : ERRMSG(\'texte\') conditionné par indicateur importé', () => {
  const f = imp(L({ rec: 1, name: 'F1' }), L({ cond: ['51'], area: "ERRMSG('Code inconnu')" }), L({ area: "ERRMSG('Toujours')" })).F1;
  assert.deepEqual(f.errorMessages, [{ text: 'Code inconnu', condition: [{ indicator: 51, negated: false }] }, { text: 'Toujours' }]);
});

test('DDS : ERRMSGID, MSGCON et indicateur de réponse refusés avec leur ligne', () => {
  assert.throws(() => imp(L({ rec: 1, name: 'F1' }), L({ area: 'ERRMSGID(MSG0001 MSGF)' })), /ERRMSGID.*ligne 2/);
  assert.throws(() => imp(L({ rec: 1, name: 'F1' }), L({ area: "ERRMSG('x' 61)" })), /ERRMSG.*indicateur de réponse.*ligne 2/);
  assert.throws(() => imp(L({ rec: 1, name: 'F1' }), L({ area: 'MSGCON(1 MSG0001 MSGF)' })), /MSGCON.*ligne 2/);
});
