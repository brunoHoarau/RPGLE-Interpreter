// Files : paramètre LIKEFILE — un fichier passé par référence à une procédure (qualifié, E/S par DS LIKEREC)
const test = require('node:test');
const assert = require('node:assert/strict');
const { parse, run } = require('./helpers');
function ctx() {
  const columns = [{ name: 'NUMCLI', type: 'packed(7:0)' }, { name: 'CLNOM', type: 'char(10)' }];
  return {
    programs: {},
    tables: {
      CLIENT: { format: 'CLIENTF', keys: ['NUMCLI'], unique: true, columns,
                data: [{ NUMCLI: 1, CLNOM: 'Dupont' }, { NUMCLI: 2, CLNOM: 'Martin' }] },
      ARCHIVE: { format: 'CLIENTF', keys: ['NUMCLI'], unique: true, columns, data: [{ NUMCLI: 9, CLNOM: 'Ancien' }] },
    },
  };
}
const HEAD = `dcl-f modele keyed template usage(*input:*output:*update:*delete) extdesc('CLIENT');
dcl-f c1 likefile(modele) extfile('CLIENT');
dcl-f c2 likefile(modele) extfile('ARCHIVE');
dcl-proc lire;
  dcl-pi *n; f likefile(modele); end-pi;
  dcl-ds r likerec(f.clientf : *all);
  read f r;
  dsply r.clnom;
  dsply %char(%eof(f));
end-proc;
`;

test('paramètre LIKEFILE : la procédure lit le fichier de l’appelant, chaque appel sur son fichier', () => {
  const out = run(HEAD + `lire(c1); lire(c2); lire(c1);`, ctx());
  assert.deepEqual(out, ['Dupont', '0', 'Ancien', '0', 'Martin', '0']);
});

test('paramètre LIKEFILE : écriture visible de l’appelant, position partagée', () => {
  const out = run(HEAD + `dcl-proc ecrire;
  dcl-pi *n; f likefile(modele); end-pi;
  dcl-ds r likerec(f.clientf : *all);
  r.numcli = 7; r.clnom = 'Neuf'; write f.clientf r;
end-proc;
dcl-ds a likerec(c1.clientf : *all);
ecrire(c1); chain 7 c1 a; dsply a.clnom;`, ctx());
  assert.deepEqual(out, ['Neuf']);
});

test('paramètre LIKEFILE : le nom du paramètre disparaît au retour', () => {
  assert.throws(() => run(HEAD + `lire(c1); dcl-ds a likerec(c1.clientf : *all); read f a;`, ctx()));
});

test('paramètre LIKEFILE : modèle inconnu ou non TEMPLATE, CONST, VALUE refusés', () => {
  const proc = (decl) => `dcl-f modele keyed template extdesc('CLIENT'); dcl-f client keyed;
dcl-proc p; dcl-pi *n; ${decl}; end-pi; end-proc;`;
  assert.throws(() => parse(proc('f likefile(inconnu)')), /inconnu/i);
  assert.throws(() => parse(proc('f likefile(client)')), /TEMPLATE/);
  assert.throws(() => parse(proc('f likefile(modele) const')), /LIKEFILE/);
  assert.throws(() => parse(proc('f likefile(modele) value')), /LIKEFILE/);
});

test('paramètre LIKEFILE : argument qui n’est pas un fichier du même modèle refusé', () => {
  const other = `dcl-f autre keyed template extdesc('CLIENT') rename(clientf:autref); dcl-f a1 likefile(autre) extfile('CLIENT');
dcl-s v char(5);
`;
  assert.throws(() => run(HEAD + other + `lire(a1);`, ctx()), /LIKEFILE/);
  assert.throws(() => run(HEAD + other + `lire(v);`, ctx()), /fichier/i);
  assert.throws(() => run(HEAD + `lire(modele);`, ctx()), /TEMPLATE/);
  assert.throws(() => run(HEAD + `lire('x');`, ctx()), /fichier/i);
});

test('paramètre LIKEFILE : OPTIONS(*NOPASS) permis, paramètre omis testé par %PARMS', () => {
  const out = run(HEAD + `dcl-proc maybe;
  dcl-pi *n; f likefile(modele) options(*nopass); end-pi;
  dcl-ds r likerec(f.clientf : *all);
  if %parms() >= 1; read f r; dsply r.clnom; else; dsply 'omis'; endif;
end-proc;
maybe(c1); maybe();`, ctx());
  assert.deepEqual(out, ['Dupont', 'omis']);
});

test('paramètre LIKEFILE : OPTIONS(*OMIT) refusé', () => {
  assert.throws(() => parse(`dcl-f modele keyed template extdesc('CLIENT');
dcl-proc p; dcl-pi *n; f likefile(modele) options(*omit); end-pi; end-proc;`), /LIKEFILE/);
});

test('paramètre LIKEFILE : prototype externe refusé à l’appel', () => {
  assert.throws(() => run(HEAD + `dcl-pr ext extpgm('EXT'); f likefile(modele); end-pr; ext(c1);`, ctx()), /LIKEFILE/);
});
