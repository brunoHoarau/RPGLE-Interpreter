// Fichiers logiques : autre chemin d'accès (clés, ordre) sur les données d'un fichier physique
const test = require('node:test');
const assert = require('node:assert/strict');
const { run } = require('./helpers');
function context(logical) {
  return {
    programs: {},
    tables: {
      CLIENT: {
        format: 'CLIENTF', keys: ['NUMCLI'],
        columns: [{ name: 'NUMCLI', type: 'packed(7:0)' }, { name: 'NOM', type: 'char(10)' }, { name: 'DATCRE', type: 'packed(8:0)' }],
        data: [
          { NUMCLI: 3, NOM: 'Durand', DATCRE: 20260301 }, { NUMCLI: 1, NOM: 'Dupont', DATCRE: 20250115 },
          { NUMCLI: 2, NOM: 'Martin', DATCRE: 20250115 },
        ],
      },
      CLIENTNOM: { pfile: 'CLIENT', format: 'CLIENTNOMF', keys: ['NOM'], ...logical },
    },
  };
}
const LIST = (file) => `
dcl-f ${file} keyed;
dcl-ds r likerec(${file === 'CLIENTNOM' ? 'CLIENTNOMF' : 'CLIENTF'}:*all);
dcl-s fin ind;
read ${file === 'CLIENTNOM' ? 'CLIENTNOMF' : 'CLIENTF'} r;
dow not %eof(${file});
  dsply r.nom;
  read ${file === 'CLIENTNOM' ? 'CLIENTNOMF' : 'CLIENTF'} r;
enddo;
*inlr = *on;
`;

test('lecture par le fichier logique : ordre de sa clé', () => {
  assert.deepEqual(run(LIST('CLIENTNOM'), context()).map(l => l.trim()), ['Dupont', 'Durand', 'Martin']);
});

test('CHAIN par la clé du fichier logique', () => {
  const out = run(`
dcl-f CLIENTNOM keyed;
dcl-s n char(10) inz('Martin');
chain n CLIENTNOMF;
dsply numcli;
*inlr = *on;`, context());
  assert.deepEqual(out.map(l => l.trim()), ['2']);
});

test('WRITE par le fichier logique : visible dans le physique', () => {
  const ctx = context();
  const out = run(`
dcl-f CLIENTNOM keyed usage(*output);
dcl-f CLIENT keyed usage(*input);
numcli = 9; nom = 'Alpha'; datcre = 1;
write CLIENTNOMF;
chain 9 CLIENTF;
dsply nom;
*inlr = *on;`, ctx);
  assert.deepEqual(out.map(l => l.trim()), ['Alpha']);
  assert.equal(ctx.tables.CLIENT.data.length, 4);
});

test('clé DESCEND : ordre décroissant, SETLL dans cet ordre', () => {
  const ctx = context({ keys: ['DATCRE', 'NUMCLI'], descend: ['DATCRE'] });
  assert.deepEqual(run(LIST('CLIENTNOM'), ctx).map(l => l.trim()), ['Durand', 'Dupont', 'Martin']);
  const out = run(`
dcl-f CLIENTNOM keyed;
dcl-s d packed(8:0) inz(20250115);
setll d CLIENTNOMF;
read CLIENTNOMF;
dsply nom;
read CLIENTNOMF;
dsply nom;
read CLIENTNOMF;
if %eof(CLIENTNOM);
  dsply 'FIN';
endif;
setll 20300101 CLIENTNOMF;
read CLIENTNOMF;
dsply nom;
*inlr = *on;`, ctx);
  assert.deepEqual(out.map(l => l.trim()), ['Dupont', 'Martin', 'FIN', 'Durand']);
});

test('clé DESCEND : zone absente des clés refusée', () => {
  assert.throws(() => run(LIST('CLIENTNOM'), context({ descend: ['DATCRE'] })), /DESCEND/);
});

const fs = require('fs');
const os = require('os');
const path = require('path');
const { loadContextFromFolder } = require('../out/context');
const { Interpreter } = require('../out/interpreter');
function folder(tables) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rpgle-lf-'));
  fs.writeFileSync(path.join(dir, 'tables.json'), JSON.stringify(tables));
  return dir;
}
const PF = { schema: { NUMCLI: 'packed(7:0)', NOM: 'char(10)' }, keys: ['NUMCLI'], format: 'CLIENTF',
  data: [{ NUMCLI: 2, NOM: 'Zoe' }, { NUMCLI: 1, NOM: 'Max' }] };

test('tables.json : fichier logique (pfile, keys, descend) partage les données du physique', () => {
  const ctx = loadContextFromFolder(folder({ CLIENT: PF, CLIENTNOM: { pfile: 'client', keys: ['nom'], format: 'CLIENTNOMF' } }));
  assert.equal(ctx.tables.CLIENTNOM.pfile, 'CLIENT');
  assert.deepEqual(ctx.tables.CLIENTNOM.keys, ['NOM']);
  assert.equal(ctx.tables.CLIENTNOM.data, ctx.tables.CLIENT.data);
  assert.deepEqual(run(LIST('CLIENTNOM'), ctx).map(l => l.trim()), ['Max', 'Zoe']);
});

test('tables.json : fichier logique invalide', () => {
  const bad = (lf, re) => assert.throws(() => loadContextFromFolder(folder({ CLIENT: PF, LF: lf })), re);
  bad({ pfile: 'ABSENT', keys: ['NOM'] }, /ABSENT/);
  bad({ pfile: 'CLIENT', keys: ['XYZ'] }, /XYZ/);
  bad({ pfile: 'CLIENT', keys: ['NOM'], descend: ['NUMCLI'] }, /descend/i);
  bad({ pfile: 'LF', keys: ['NOM'] }, /logique/);
  bad({ pfile: 'CLIENT', keys: ['NOM'], schema: {}, data: [] }, /pfile/);
});

test('SQL sur un fichier logique : mêmes lignes que le physique', () => {
  const ctx = loadContextFromFolder(folder({ CLIENT: PF, CLIENTNOM: { pfile: 'CLIENT', keys: ['NOM'] } }));
  const out = run(`
dcl-s n char(10);
exec sql delete from CLIENT where NUMCLI = 1;
exec sql select NUMCLI into :c from CLIENTNOM;
dsply c;
*inlr = *on;`.replace('dcl-s n char(10);', 'dcl-s c int(10);'), ctx);
  assert.deepEqual(out.map(l => l.trim()), ['2']);
});

test('UPDATE par le logique : visible dans le physique, enregistrement verrouillé pour les deux', () => {
  const ctx = context();
  const out = run(`
dcl-f CLIENTNOM keyed usage(*update);
dcl-f CLIENT keyed usage(*update);
dcl-s n char(10) inz('Martin');
chain n CLIENTNOMF;
nom = 'Zebre';
update CLIENTNOMF;
chain(e) 2 CLIENTF;
dsply nom;
*inlr = *on;`, ctx);
  assert.deepEqual(out.map(l => l.trim()), ['Zebre']);
  assert.equal(ctx.tables.CLIENT.data.find(r => r.NUMCLI === 2).NOM, 'Zebre');
});

test('verrou posé par le logique : le physique ne peut pas lire cet enregistrement en mise à jour', () => {
  assert.throws(() => run(`
dcl-f CLIENTNOM keyed usage(*update);
dcl-f CLIENT keyed usage(*update);
dcl-s n char(10) inz('Martin');
chain n CLIENTNOMF;
chain 2 CLIENTF;
*inlr = *on;`, context()), /verrou|lock/i);
});
