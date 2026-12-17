// SQL : fonctions de chaîne complémentaires (réf. Db2 for i SQL : LPAD, RPAD, ASCII, CHR, CHAR_LENGTH, INSTR/LOCATE_IN_STRING,
// POSITION, OVERLAY, TRANSLATE, SOUNDEX, DIFFERENCE)
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { run, customersContext } = require('./helpers');
const { parseExpression } = require(path.join(__dirname, '..', 'out', 'sql-engine', 'expression'));
const { evaluateExpression } = require(path.join(__dirname, '..', 'out', 'sql-engine', 'evaluate'));

const ev = text => evaluateExpression(parseExpression(text, new Set()), {}, { get: () => undefined, set() {} });
const refuse = text => assert.throws(() => ev(text), /pas encore supporté/, text);

test('LPAD et RPAD : remplissage, motif partiel, troncature à gauche de la chaîne (réf. exemples 1, 2, 4)', () => {
  assert.equal(ev("lpad('Chris', 15, '.')"), '..........Chris');
  assert.equal(ev("rpad('Chris', 15, '.')"), 'Chris..........');
  assert.equal(ev("lpad('Meg', 5, '.')"), '..Meg');
  assert.equal(ev("rpad('Jeff', 5, '.')"), 'Jeff.');
  assert.equal(ev("lpad('Jeff', 15, '123')"), '12312312312Jeff');
  assert.equal(ev("rpad('Jeff', 10, '123')"), 'Jeff123123');
  assert.equal(ev("lpad('Chris', 3, '.')"), 'Chr');
  assert.equal(ev("rpad('Chris', 3, '.')"), 'Chr');
  assert.equal(ev("lpad('Chris', 0, '.')"), '');
});

test('LPAD et RPAD : blanc par défaut, pad vide sans remplissage, argument nul', () => {
  assert.equal(ev("lpad('ab', 4)"), '  ab');
  assert.equal(ev("rpad('ab', 4)"), 'ab  ');
  assert.equal(ev("lpad('ab', 4, '')"), 'ab');
  assert.equal(ev("lpad(null, 4, '.')"), null);
  assert.equal(ev("rpad('ab', null, '.')"), null);
  assert.equal(ev("rpad('ab', 4, null)"), null);
});

test('LPAD et RPAD : longueur négative et nombre en argument refusés', () => {
  refuse("lpad('ab', -1, '.')");
  refuse("rpad('ab', 2.5, '.')");
  refuse("lpad(12, 5, '.')");
});

test('ASCII et CHR (caractères ASCII de base)', () => {
  assert.equal(ev("ascii('A')"), 65);
  assert.equal(ev("ascii('ABC')"), 65);
  assert.equal(ev("ascii('a')"), 97);
  assert.equal(ev("ascii(null)"), null);
  assert.equal(ev('chr(65)'), 'A');
  assert.equal(ev('chr(0)'), ' ');
  assert.equal(ev('chr(null)'), null);
});

test('CHR hors de 0..255 donne null ; ASCII d\'une chaîne vide ou hors ASCII, CHR hors ASCII de base : refusés', () => {
  assert.equal(ev('chr(256)'), null);
  assert.equal(ev('chr(-1)'), null);
  refuse("ascii('')");
  refuse("ascii('é')");
  refuse('chr(200)');
});

test('CHAR_LENGTH et CHARACTER_LENGTH comptent les caractères, blancs de fin compris', () => {
  assert.equal(ev("char_length('abc')"), 3);
  assert.equal(ev("character_length('abc  ')"), 5);
  assert.equal(ev("char_length('')"), 0);
  assert.equal(ev('char_length(null)'), null);
});

test('INSTR et LOCATE_IN_STRING : départ, instance, recherche arrière (réf. WINNING)', () => {
  assert.equal(ev("instr('WINNING', 'N')"), 3);
  assert.equal(ev("locate_in_string('WINNING', 'N', 1, 3)"), 6);
  assert.equal(ev("locate_in_string('WINNING', 'N', 3, 2)"), 4);
  assert.equal(ev("locate_in_string('WINNING', 'N', 3, 3)"), 6);
  assert.equal(ev("locate_in_string('WINNING', 'N', -1, 3)"), 3);
  assert.equal(ev("locate_in_string('WINNING', 'N', -3, 2)"), 3);
  assert.equal(ev("locate_in_string('WINNING', 'N', -3, 3)"), 0);
  assert.equal(ev("instr('WINNING', 'Z')"), 0);
  assert.equal(ev("instr('WINNING', '')"), 1);
  assert.equal(ev("instr('', 'A')"), 0);
  assert.equal(ev("instr('WINNING', null)"), null);
});

test('INSTR : départ nul et instance inférieure à 1 refusés', () => {
  refuse("instr('WINNING', 'N', 0)");
  refuse("instr('WINNING', 'N', 1, 0)");
  assert.throws(() => ev("instr('WINNING', 'N', 1, 2, 1)"), /Nombre d'arguments/);
});

test('POSITION(x IN y) et POSITION(x, y)', () => {
  assert.equal(ev("position('NN' in 'WINNING')"), 3);
  assert.equal(ev("position('NN', 'WINNING')"), 3);
  assert.equal(ev("position('Z' in 'WINNING')"), 0);
  assert.equal(ev("position(null in 'WINNING')"), null);
});

test('OVERLAY : syntaxe PLACING et syntaxe à virgules (réf. exemples)', () => {
  assert.equal(ev("overlay('INSERTING' placing 'IS' from 4 for 2)"), 'INSISTING');
  assert.equal(ev("overlay('INSERTING', 'IS', 4, 0)"), 'INSISERTING');
  assert.equal(ev("overlay('INSERTING', '', 4, 2)"), 'INSTING');
  assert.equal(ev("overlay('INSERTING', 'XX', 1, 0)"), 'XXINSERTING');
  assert.equal(ev("overlay('INSERTING', 'XX', 1, 3)"), 'XXERTING');
  assert.equal(ev("overlay('ABCABC' placing 'XX' from 7 for 0)"), 'ABCABCXX');
  assert.equal(ev("overlay('ABC' placing null from 1 for 1)"), null);
});

test('OVERLAY : départ ou longueur hors bornes, source vide refusés', () => {
  refuse("overlay('ABC' placing 'X' from 0 for 1)");
  refuse("overlay('ABC' placing 'X' from 5 for 1)");
  refuse("overlay('ABC' placing 'X' from 1 for 4)");
  refuse("overlay('' placing 'X' from 1 for 0)");
  refuse("overlay('ABCDEF' placing 'XY' from 3)");
});

test('TRANSLATE : majuscules, conversion par table, remplissage (réf. exemples SITE)', () => {
  assert.equal(ev("translate('abcdef')"), 'ABCDEF');
  assert.equal(ev("translate('Pivabiska Lake Place', '$', 'L')"), 'Pivabiska $ake Place');
  assert.equal(ev("translate('Pivabiska Lake Place', '$$', 'Ll')"), 'Pivabiska $ake P$ace');
  assert.equal(ev("translate('Pivabiska Lake Place', 'pLA', 'Place', '.')"), 'pivAbiskA LAk. pLA..');
  assert.equal(ev("translate('aab', 'xy', 'aab')"), 'xx ');
  assert.equal(ev("translate('abc', 'XYZ', 'aa')"), 'Xbc');
  assert.equal(ev('translate(null)'), null);
});

test('TRANSLATE : deux arguments, table de sortie sans table d\'entrée, pad de plus d\'un caractère : refusés', () => {
  refuse("translate('abc', 'X')");
  refuse("translate('abc', 'X', 'a', 'zz')");
});

test('SOUNDEX et DIFFERENCE (réf. CONSTRAINT / CONSTANT / CONTRITE)', () => {
  assert.equal(ev("soundex('CONSTRAINT')"), 'C523');
  assert.equal(ev("soundex('CONSTANT')"), 'C523');
  assert.equal(ev("soundex('CONTRITE')"), 'C536');
  assert.equal(ev("soundex('constraint')"), 'C523');
  assert.equal(ev("soundex('Lee')"), 'L000');
  assert.equal(ev("difference('CONSTRAINT', 'CONSTANT')"), 4);
  assert.equal(ev("difference('CONSTRAINT', 'CONTRITE')"), 2);
  assert.equal(ev('soundex(null)'), null);
  assert.equal(ev("difference('A', null)"), null);
});

test('SOUNDEX : chaîne vide, non alphabétique, H ou W après la 1re lettre (traitement non documenté) : refusés', () => {
  refuse("soundex('')");
  refuse("soundex('A1')");
  refuse("soundex('Ashcraft')");
});

test('en SQL embarqué : colonnes et variables hôtes', () => {
  const [a, b, c, d] = run(`
    dcl-s r varchar(30);
    dcl-s n int(10);
    exec sql select rpad(name, 8, '.') into :r from customers fetch first 1 row only;
    dsply r;
    exec sql select position('on' in name) into :n from customers fetch first 1 row only;
    dsply n;
    exec sql select overlay(name placing 'XX' from 2 for 1) into :r from customers fetch first 1 row only;
    dsply r;
    exec sql select char_length(name) into :n from customers fetch first 1 row only;
    dsply n;
  `, customersContext());
  assert.deepEqual([a, b, c, d], ['Dupont..', '4', 'DXXpont', '6']);
});
