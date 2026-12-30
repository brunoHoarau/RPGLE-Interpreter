// EXEC SQL SET OPTION : instruction de précompilation (non exécutable), options sans effet acceptées, COMMIT = *NONE honoré, autres refusées
const test = require('node:test');
const assert = require('node:assert/strict');
const { run } = require('./helpers');

const ctx = () => ({
  programs: {},
  tables: {
    CLIENT: {
      format: 'CLIENTF', keys: ['NUMCLI'], unique: true,
      columns: [{ name: 'NUMCLI', type: 'packed(7:0)' }, { name: 'NOM', type: 'char(10)' }, { name: 'SOLDE', type: 'packed(9:2)' }],
      data: [{ NUMCLI: 1, NOM: 'Dupont', SOLDE: 100 }],
    },
  },
});
const refused = (options, message) => assert.throws(() => run(`exec sql set option ${options};\ndsply 'x';`, ctx()), message);

test('SET OPTION : options sans effet sur l\'émulation, le programme continue', () => {
  assert.deepEqual(run(`exec sql set option closqlcsr = *endmod, naming = *sys, dbgview = *source;\ndsply 'ok';`, ctx()), ['ok']);
  assert.deepEqual(run(`exec sql set option alwcpydta = *optimize, sqlpath = *libl, usrprf = *owner, compileopt = 'INCDIR(''/x'')';\ndsply 'ok';`, ctx()), ['ok']);
  assert.deepEqual(run(`exec sql set option commit = *chg, datfmt = *iso, timfmt = *iso, srtseq = *hex, decmpt = *period, decresult = (31, 31, 0);\ndsply 'ok';`, ctx()), ['ok']);
});

test('SET OPTION n\'est pas une instruction exécutable : SQLCOD reste à 0 et aucun SQL n\'est lancé', () => {
  assert.deepEqual(run(`exec sql set option commit = *none;\ndsply sqlcod;`, ctx()), ['0']);
});

test('COMMIT = *NONE : ROLBK n\'annule pas les modifications SQL (pas de contrôle d\'engagement)', () => {
  const c = ctx();
  run(`exec sql set option commit = *none;\nexec sql insert into client (numcli, nom, solde) values (3, 'Neuf', 1);\nexec sql rollback;`, c);
  assert.equal(c.tables.CLIENT.data.length, 2);
});

test('sans SET OPTION (ou COMMIT = *CHG) : ROLLBACK annule les modifications SQL', () => {
  for (const head of ['', 'exec sql set option commit = *chg;\n']) {
    const c = ctx();
    run(`${head}exec sql insert into client (numcli, nom, solde) values (3, 'Neuf', 1);\nexec sql rollback;`, c);
    assert.equal(c.tables.CLIENT.data.length, 1, head);
  }
});

test('SET OPTION : options dont l\'effet n\'est pas simulé, refusées', () => {
  refused('datfmt = *usa', /SET OPTION DATFMT = \*USA : pas encore supporté/);
  refused('timfmt = *eur', /SET OPTION TIMFMT = \*EUR/);
  refused('srtseq = *langidshr', /SET OPTION SRTSEQ = \*LANGIDSHR/);
  refused('decmpt = *comma', /SET OPTION DECMPT = \*COMMA/);
  refused('decresult = (63, 31, 0)', /SET OPTION DECRESULT = \( 63 , 31 , 0 \)/);
  refused('systime = *utc', /SET OPTION SYSTIME/);
  refused('extind = *yes', /SET OPTION EXTIND = \*YES/);
});

test('SET OPTION : option inconnue ou syntaxe invalide', () => {
  refused('zzz = *yes', /SET OPTION ZZZ : pas encore supporté/);
  refused('commit', /SET OPTION/);
  refused('commit = *bidon', /SET OPTION COMMIT = \*BIDON/);
});
