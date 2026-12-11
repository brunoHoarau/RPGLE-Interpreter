// Constructions courantes débloquées par le lot « gains rapides »
const test = require('node:test');
const assert = require('node:assert/strict');
const { parse, run, runRaw } = require('./helpers');

const NOT_SUPPORTED = /pas encore support/i;
const INCOMPATIBLE = /types incompatibles/i;

test('+=, -=, *=, /= et **= sur des nombres', () => {
  const out = run(`
    dcl-s n packed(7:2) inz(10);
    n += 5;
    dsply %char(n);
    n -= 2.5;
    dsply %char(n);
    n *= 2 + 2;
    dsply %char(n);
    n /= 5;
    dsply %char(n);
    n **= 2;
    dsply %char(n);
  `);
  assert.deepEqual(out, ['15.00', '12.50', '50.00', '10.00', '100.00']);
});

test('+= concatène du caractère et respecte la longueur déclarée', () => {
  const out = run(`
    dcl-s v varchar(5) inz('ab');
    v += 'cd';
    dsply v;
    v += 'efgh';
    dsply v;
  `);
  assert.deepEqual(out, ['abcd', 'abcde']);
});

test('opérateurs composés sur un champ de DS, avec EVAL, et sur une date', () => {
  const out = run(`
    dcl-ds cpt qualified;
      lignes int(10);
    end-ds;
    dcl-ds totaux;
      montant packed(7:2);
    end-ds;
    dcl-s d date inz(D'2026-10-04');
    cpt.lignes += 1;
    eval cpt.lignes *= 10;
    montant += 1.5;
    d += %days(1);
    dsply %char(cpt.lignes);
    dsply %char(montant);
    dsply d;
  `);
  assert.deepEqual(out, ['10', '1.50', '2026-10-05']);
});

test('opérateur composé : erreurs habituelles', () => {
  assert.throws(() => run(`dcl-s d date; d += 1;`), INCOMPATIBLE);
  assert.throws(() => run(`dcl-s n int(5) inz(1); n /= 0;`), /RNX0102/);
  assert.throws(() => run(`dcl-s n int(3) inz(100); n += 100;`), /RNX0103/);
  assert.throws(() => run(`inconnu += 1;`), /non déclarée/i);
});

test('les opérateurs ordinaires restent inchangés', () => {
  const out = run(`
    dcl-s n int(10) inz(3);
    dcl-s b ind;
    n = n * 2 ** 2;
    b = *on;
    if n = 12 and b = *on;
      dsply 'ok';
    endif;
    n = -1;
    dsply %char(n);
  `);
  assert.deepEqual(out, ['ok', '-1']);
});

test('paramètres *N dans un prototype', () => {
  const ctx = { tables: {}, files: {}, programs: { CALCUL: { calls: [{ set: { resultat: 7 } }] } } };
  const out = run(`
    dcl-pr calcul extpgm('CALCUL');
      *n char(10) const;
      resultat packed(5:0);
      *N packed(4:0) options(*nopass);
    end-pr;
    dcl-s r packed(5:0);
    calcul('A' : r);
    dsply %char(r);
  `, ctx);
  assert.deepEqual(out, ['7']);
});

test('*N reste interdit comme nom de paramètre de DCL-PI', () => {
  assert.throws(() => parse(`dcl-proc p; dcl-pi *n; *n int(5); end-pi; end-proc;`));
});

test('%STATUS sans parenthèses', () => {
  const out = run(`
    dcl-s n int(5) inz(1);
    monitor;
      n = n / 0;
    on-error;
      if %status = 102;
        dsply 'statut ' + %char(%status);
      endif;
    endmon;
  `);
  assert.deepEqual(out, ['statut 102']);
});

test('variables, champs et paramètres nommés comme un type', () => {
  const out = run(`
    dcl-s zoned zoned(4:0);
    dcl-s packed packed(5) inz(9);
    dcl-s date date inz(D'2026-10-04');
    dcl-s pointer int(5) inz(3);
    dcl-ds char qualified;
      int int(10) inz(4);
    end-ds;
    zoned = 8 + 47;
    zoned += 1;
    if packed = 9 or zoned = 0;
      dsply %char(zoned);
    endif;
    char.int += pointer;
    dsply %char(char.int);
    dsply date;
    dsply %char(time(2));
    dcl-proc time;
      dcl-pi *n int(10);
        varchar int(10) value;
      end-pi;
      return varchar * 10;
    end-proc;
  `);
  assert.deepEqual(out, ['56', '7', '2026-10-04', '20']);
});

test('un mot de type reste un type en position de type', () => {
  assert.throws(() => parse(`dcl-s p pointer(*other);`), NOT_SUPPORTED);
});

test('affectation composée sur un élément de tableau : refusée explicitement', () => {
  assert.throws(() => parse(`dcl-s x int(5); x(1) += 2;`), NOT_SUPPORTED);
});

test('DS d\'indicateurs avec POS', () => {
  const out = run(`
    dcl-ds indicateurs;
      Sortie  ind pos(3);
      Annuler ind pos(12);
    end-ds;
    dcl-ds zones qualified;
      code char(2) pos(5) inz('xy');
      montant packed(7:2);
    end-ds;
    Sortie = *on;
    if Sortie and not Annuler;
      dsply 'sortie';
    endif;
    zones.montant = 12.5;
    dsply zones.code + %char(zones.montant);
  `);
  assert.deepEqual(out, ['sortie', 'xy12.50']);
});

test('POS : chevauchement refusé (sauf DS texte), valeur invalide, POS hors DS', () => {
  assert.doesNotThrow(() => parse(`dcl-ds d; a char(4) pos(1); b char(2) pos(3); end-ds;`));   // DS texte : octets partagés (ds-overlay.test.js)
  assert.throws(() => parse(`dcl-ds d; a packed(7:2) pos(1); b char(2) pos(3); end-ds;`),
    err => NOT_SUPPORTED.test(err.message) && /chevauch/i.test(err.message));
  assert.throws(() => parse(`dcl-ds d; a packed(7:2); b ind pos(4); end-ds;`), /chevauch/i);
  assert.throws(() => parse(`dcl-ds d; a ind pos(0); end-ds;`), /POS/);
  assert.throws(() => parse(`dcl-s x ind pos(3);`), NOT_SUPPORTED);
});

test('POS : champs contigus sans chevauchement acceptés', () => {
  assert.doesNotThrow(() => parse(`dcl-ds d; a char(4) pos(1); b char(2) pos(5); c int(10); end-ds;`));
  assert.doesNotThrow(() => parse(`dcl-ds d; a varchar(3); b date pos(6); end-ds;`));
});

test('POS : varchar avec préfixe de 4 octets', () => {
  assert.throws(() => parse(`dcl-ds d; a varchar(10:4); b char(1) pos(13); end-ds;`), /chevauch/i);
  assert.doesNotThrow(() => parse(`dcl-ds d; a varchar(10:4); b char(1) pos(15); end-ds;`));
  assert.doesNotThrow(() => parse(`dcl-ds d; a varchar(10:2); b char(1) pos(13); end-ds;`));
  assert.throws(() => parse(`dcl-ds d; a varchar(10:3); b char(1) pos(20); end-ds;`),
    err => NOT_SUPPORTED.test(err.message) && /VARCHAR/.test(err.message));
});

test('POS : champ sans longueur refusé dans une DS avec POS', () => {
  assert.throws(() => parse(`dcl-ds d; a char; b char(1) pos(1); end-ds;`), /longueur manquante.*\bA\b/i);
  assert.doesNotThrow(() => parse(`dcl-ds d; a char; b char(1); end-ds;`));
});

test('POS : cas de chevauchement et de syntaxe complémentaires', () => {
  assert.throws(() => parse(`dcl-ds d; a packed(9:0) pos(1); b char(1) pos(20); c char(2) pos(5); end-ds;`), /chevauch/i);
  assert.throws(() => parse(`dcl-ds d; a zoned(2:0) pos(10); b char(2); c char(1) pos(12); end-ds;`), /chevauch/i);
  assert.doesNotThrow(() => parse(`dcl-ds d; a char(2) pos(10); b char(2); c char(1) pos(14); end-ds;`));
  assert.deepEqual(run(`
    dcl-ds d qualified; a char(2) inz('xy') pos(5); end-ds;
    dsply d.a;
  `), ['xy']);
  assert.throws(() => parse(`dcl-ds d; a ind pos(x); end-ds;`), /POS\(x\) invalide/);
  assert.throws(() => parse(`dcl-ds d; a ind pos(); end-ds;`), /POS\(\) invalide/);
  assert.throws(() => parse(`dcl-ds d; a ind pos; end-ds;`));
});

// --- Corrections de la relecture finale ---

test('POS en arrière suivi d\'un champ sans POS : refusé', () => {
  assert.throws(() => parse(`dcl-ds d; a char(2) pos(10); b char(2) pos(1); c char(2); end-ds;`),
    err => NOT_SUPPORTED.test(err.message) && /sans POS/i.test(err.message));
  assert.doesNotThrow(() => parse(`dcl-ds d; a char(2) pos(1); b char(2) pos(10); c char(2); end-ds;`));
});

test('EVAL et CALLP suivis d\'un nom de type', () => {
  const out = run(`
    dcl-s zoned zoned(4:0);
    eval zoned = 5;
    eval zoned += 1;
    dsply %char(zoned);
    callp time(2);
    time(2);
    dcl-proc time;
      dcl-pi *n int(10);
        n int(10) value;
      end-pi;
      dsply 'time ' + %char(n);
      return n;
    end-proc;
  `);
  assert.deepEqual(out, ['6', 'time 2', 'time 2']);
});

test('DCL-PI avec un nom de type', () => {
  const out = run(`
    dsply %char(time(3));
    dcl-proc time;
      dcl-pi time int(10);
        n int(10) value;
      end-pi;
      return n + 1;
    end-proc;
  `);
  assert.deepEqual(out, ['4']);
});

test('POS répété refusé', () => {
  assert.throws(() => parse(`dcl-ds d; a char(1) pos(1) pos(5); end-ds;`), /POS indiqué deux fois pour le champ A/);
});

test('POS démesuré refusé', () => {
  assert.throws(() => parse(`dcl-ds d; a char(1) pos(99999999999999999999); end-ds;`), /POS\(.*\)/);
  assert.throws(() => parse(`dcl-ds d; a char(1) pos(16773105); end-ds;`), /POS\(.*\)/);
});

test('appel sans parenthèses d\'une procédure nommée comme un type', () => {
  const out = run(`
    time;
    dcl-proc time;
      dsply 'appel';
    end-proc;
  `);
  assert.deepEqual(out, ['appel']);
});

test('trace et réécriture d\'un paramètre *N de bouchon', () => {
  const src = `
    dcl-pr calcul extpgm('CALCUL');
      *n char(10) const;
      *n packed(5:0);
    end-pr;
    dcl-s r packed(5:0);
    calcul('A' : r);
    dsply %char(r);
  `;
  const ctx = { tables: {}, files: {}, programs: { CALCUL: { calls: [{ set: { '*N(2)': 9 } }] } } };
  const raw = runRaw(src, ctx);
  assert.ok(raw.some(l => /\[APPEL\]/.test(l) && l.includes("*N(1)='A'")), raw.join('\n'));
  assert.deepEqual(run(src, { tables: {}, files: {}, programs: { CALCUL: { calls: [{ set: { '*N(2)': 9 } }] } } }), ['9']);
});

test('champ de DS non qualifiée nommé comme un type avec +=', () => {
  assert.deepEqual(run(`
    dcl-ds t; int int(10) inz(1); end-ds;
    int += 2;
    dsply %char(int);
  `), ['3']);
});

test('variable hôte de type date refusée dans exec sql', () => {
  assert.throws(() => parse(`
    dcl-s date date;
    exec sql select name into :n from customers where id = :date;
  `), NOT_SUPPORTED);
});

// --- %EDITC ---

function editc(decl, value, code) {
  const out = run(`
    dcl-s n ${decl};
    n = ${value};
    dsply ('[' + %editc(n : '${code}') + ']');
  `);
  return out[0];
}

test('%EDITC : codes J, A et N avec signe', () => {
  assert.equal(editc('zoned(7:2)', '12345.67', 'J'), '[12,345.67 ]');
  assert.equal(editc('zoned(7:2)', '-12345.67', 'J'), '[12,345.67-]');
  assert.equal(editc('zoned(7:2)', '-12345.67', 'A'), '[12,345.67CR]');
  assert.equal(editc('zoned(7:2)', '12345.67', 'A'), '[12,345.67  ]');
  assert.equal(editc('packed(5:2)', '-5', 'N'), '[  -5.00]');
});

test('%EDITC : zéro avec les codes 1 et 2', () => {
  assert.equal(editc('packed(5:2)', '0', '1'), '[   .00]');
  assert.equal(editc('packed(5:2)', '0', '2'), '[      ]');
  assert.equal(editc('packed(5:0)', '0', '1'), '[     0]');
  assert.equal(editc('packed(5:0)', '0', 'K'), '[       ]');
  assert.equal(editc('packed(5:2)', '0', 'K'), '[       ]');
});

test('%EDITC : séparateurs de milliers blanchis dans la zone supprimée', () => {
  assert.equal(editc('zoned(9:2)', '12.5', '1'), '[       12.50]');
  assert.equal(editc('zoned(9:2)', '1234567.89', '1'), '[1,234,567.89]');
  assert.equal(editc('zoned(9:2)', '1234567.89', '3'), '[1234567.89]');
  assert.equal(editc('zoned(9:2)', '0.5', '1'), '[         .50]');
});

test('%EDITC : codes X, Y et Z', () => {
  assert.equal(editc('zoned(10:0)', '94558100', 'X'), '[0094558100]');
  assert.equal(editc('int(10)', '42', 'X'), '[0000000042]');
  assert.equal(editc('zoned(10:0)', '0', 'X'), '[0000000000]');
  assert.equal(editc('zoned(5:0)', '-123', 'Z'), '[  123]');
  assert.equal(editc('zoned(5:2)', '1.5', 'Z'), '[  150]');
  assert.equal(editc('zoned(5:0)', '0', 'Z'), '[     ]');
  assert.equal(editc('zoned(6:0)', '31587', 'Y'), '[ 3/15/87]');
  assert.equal(editc('zoned(6:0)', '121587', 'Y'), '[12/15/87]');
  assert.equal(editc('zoned(8:0)', '1012024', 'Y'), '[ 1/01/2024]');
});

test('%EDITC : int et code en minuscule', () => {
  assert.equal(editc('int(5)', '-7', 'j'), '[     7-]');
  assert.equal(editc('int(5)', '1234', 'J'), '[ 1,234 ]');
});

test('%EDITC : refus', () => {
  const prog = body => `dcl-s n zoned(5:0); dcl-s c char(5); n = 1; c = 'a'; ${body}`;
  assert.throws(() => run(prog(`dsply %editc(n : 'E');`)), /code/i);
  assert.throws(() => run(prog(`dsply %editc(n : 'ab');`)), /code/i);
  assert.throws(() => run(prog(`dsply %editc(5 : 'J');`)), NOT_SUPPORTED);
  assert.throws(() => run(prog(`dsply %editc(n + 1 : 'J');`)), NOT_SUPPORTED);
  assert.throws(() => run(prog(`dsply %editc(c : 'J');`)), INCOMPATIBLE);
  assert.throws(() => run(prog(`n = -1; dsply %editc(n : 'X');`)), NOT_SUPPORTED);
  assert.throws(() => run(prog(`dsply %editc(n : 'Y');`)), NOT_SUPPORTED);
  assert.throws(() => run(`dcl-s m zoned(6:0); m = 0; dsply %editc(m : 'Y');`), NOT_SUPPORTED);
  assert.throws(() => run(`dcl-s m zoned(6:2); m = 1; dsply %editc(m : 'Y');`), NOT_SUPPORTED);
});
