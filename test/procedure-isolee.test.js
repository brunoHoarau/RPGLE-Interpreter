// Interpreter.callProc : appel d'une procédure sans exécuter le corps du programme
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { parse, run } = require('./helpers');
const { Interpreter } = require(path.join(__dirname, '..', 'out', 'interpreter'));

const DOUBLE = `
  dcl-proc double;
    dcl-pi *n int(10);
      n int(10) const;
    end-pi;
    return n * 2;
  end-proc;
`;

test('callProc renvoie la valeur de retour', () => {
  const r = new Interpreter().callProc(parse(DOUBLE), 'double', [7]);
  assert.equal(r.value, 14);
  assert.deepEqual(r.params, [7]);
});

test('le corps du programme n\'est pas exécuté', () => {
  const it = new Interpreter();
  it.callProc(parse(`dsply 'corps';\n${DOUBLE}`), 'double', [1]);
  assert.deepEqual(it.runtime.getOutput(), []);
});

test('*INZSR est exécuté et ses globales sont visibles', () => {
  const ast = parse(`
    dcl-s g int(10);
    begsr *inzsr;
      g = 42;
    endsr;
    dcl-proc lire;
      dcl-pi *n int(10);
      end-pi;
      return g;
    end-proc;
  `);
  assert.equal(new Interpreter().callProc(ast, 'lire', []).value, 42);
});

test('une valeur inz globale est visible', () => {
  const ast = parse(`
    dcl-s g int(10) inz(5);
    dcl-proc lire;
      dcl-pi *n int(10);
      end-pi;
      return g;
    end-proc;
  `);
  assert.equal(new Interpreter().callProc(ast, 'lire', []).value, 5);
});

test('paramètre par référence rendu modifié, const inchangé', () => {
  const ast = parse(`
    dcl-proc incr;
      dcl-pi *n;
        a int(10);
        b int(10) const;
      end-pi;
      a = a + b;
    end-proc;
  `);
  const r = new Interpreter().callProc(ast, 'incr', [1, 10]);
  assert.deepEqual(r.params, [11, 10]);
  assert.equal(r.value, undefined);
});

test('deux callProc sur la même instance conservent une globale modifiée', () => {
  const ast = parse(`
    dcl-s cpt int(10);
    dcl-proc next;
      dcl-pi *n int(10);
      end-pi;
      cpt += 1;
      return cpt;
    end-proc;
  `);
  const it = new Interpreter();
  assert.equal(it.callProc(ast, 'next', []).value, 1);
  assert.equal(it.callProc(ast, 'next', []).value, 2);
});

test('aucune trace des arguments temporaires', () => {
  const it = new Interpreter();
  it.callProc(parse(DOUBLE), 'double', [3]);
  assert.equal(it.runtime.hasVariable('*proc_arg0'), false);
  assert.throws(() => it.callProc(parse(DOUBLE), 'double', [1, 2]), /Nombre de param/i);
  assert.equal(it.runtime.hasVariable('*proc_arg0'), false);
  assert.equal(it.runtime.hasVariable('*proc_arg1'), false);
});

test('procédure inconnue', () => {
  assert.throws(() => new Interpreter().callProc(parse(DOUBLE), 'inconnue', []), /Procédure non trouvée: inconnue/);
});

test('trop d\'arguments et argument requis manquant', () => {
  const it = new Interpreter();
  const ast = parse(DOUBLE);
  assert.throws(() => it.callProc(ast, 'double', [1, 2]), /Nombre de paramètres incorrect pour double : 2 re.u\(s\), 1 attendu\(s\)/);
  assert.throws(() => it.callProc(ast, 'double', []), /Nombre de paramètres incorrect pour double : 0 re.u\(s\), 1 attendu\(s\)/);
});

test('un chain dans la procédure lit une table du contexte', () => {
  const ctx = {
    tables: {
      CLIENT: { format: 'CLIENTF', keys: ['NUMCLI'], columns: [{ name: 'NUMCLI', type: 'int(10)' }, { name: 'NOM', type: 'char(10)' }], data: [{ NUMCLI: 5, NOM: 'DUPONT' }] },
    },
    programs: {},
  };
  const ast = parse(`
    dcl-f client keyed;
    dcl-proc nom;
      dcl-pi *n char(10);
        k int(10) const;
      end-pi;
      chain k clientf;
      return nom;
    end-proc;
  `);
  const it = new Interpreter(ctx);
  assert.equal(it.callProc(ast, 'nom', [5]).value.trim(), 'DUPONT');
  it.finish();
});

test('finish est idempotent', () => {
  const it = new Interpreter();
  it.callProc(parse(DOUBLE), 'double', [1]);
  it.finish();
  it.finish();
  new Interpreter().finish();
});

test('paramètre DS sans options : refus explicite de callProc', () => {
  const ast = parse(`
    dcl-ds pt qualified;
      x int(10);
    end-ds;
    dcl-proc p;
      dcl-pi *n;
        d likeds(pt);
      end-pi;
    end-proc;
  `);
  assert.throws(() => new Interpreter().callProc(ast, 'p', [{ x: 1 }]),
    /Paramètre structure de données D \(LIKEDS\) de la procédure p : pas encore supporté par callProc/);
});

test('une erreur de coercition nomme le paramètre de la procédure', () => {
  const it = new Interpreter();
  assert.throws(() => it.callProc(parse(DOUBLE), 'double', ['abc']), err => /affectée à n \(/.test(err.message) && !/proc_arg/.test(err.message));
});

const INZ_RETURN = `
  dcl-s g int(10);
  dsply 'corps';
  begsr *inzsr;
    g = 7;
    dsply 'inz';
    return;
    g = 99;
  endsr;
  dcl-proc lire;
    dcl-pi *n int(10);
    end-pi;
    return g;
  end-proc;
`;

test('RETURN dans *INZSR termine le programme sans exécuter le corps', () => {
  assert.deepEqual(run(INZ_RETURN), ['inz']);
});

test('RETURN dans *INZSR : l\'initialisation s\'arrête, la procédure voit les globales posées avant', () => {
  assert.equal(new Interpreter().callProc(parse(INZ_RETURN), 'lire', []).value, 7);
});

test('callProc suivi de execute sur la même instance libère les verrous précédents', () => {
  const ctx = { tables: { T: { format: 'TF', keys: ['ID'], columns: [{ name: 'ID', type: 'int(10)' }], data: [{ ID: 1 }] } }, programs: {} };
  const it = new Interpreter(ctx);
  it.callProc(parse(`dcl-f t keyed usage(*update);\ndcl-proc q;\n dcl-pi *n; end-pi;\n chain 1 tf;\nend-proc;`), 'q', []);
  assert.deepEqual(it.execute(parse(`dsply 'ok';`)), ['[DSPLY] ok']);
});

const MILIEU = `
  dcl-proc trois;
    dcl-pi *n int(10);
      a int(10) const;
      b int(10) const;
      c int(10) const options(*nopass);
    end-pi;
    return a + b;
  end-proc;
`;

test('paramètre du milieu omis : message explicite', () => {
  assert.throws(() => new Interpreter().callProc(parse(MILIEU), 'trois', [1, undefined, 3]),
    /Paramètre B de la procédure trois non passé : seuls les derniers paramètres options\(\*nopass\) peuvent être omis/);
});

test('derniers paramètres *nopass omis : undefined dans params', () => {
  const r = new Interpreter().callProc(parse(MILIEU), 'trois', [1, 2]);
  assert.equal(r.value, 3);
  assert.deepEqual(r.params, [1, 2, undefined]);
});

test('une erreur sur le 12e paramètre nomme p12, pas p1', () => {
  const names = Array.from({ length: 12 }, (_, i) => `p${i + 1}`);
  const ast = parse(`
    dcl-proc douze;
      dcl-pi *n int(10);
        ${names.map((n, i) => `${n} ${'int(10)'}`).join(';\n        ')};
      end-pi;
      return 1;
    end-proc;
  `);
  const args = [...Array(11).fill(1), 'abc'];
  assert.throws(() => new Interpreter().callProc(ast, 'douze', args), err => /\bp12\b/.test(err.message) && !/proc_arg|\bp11\b/.test(err.message));
});

test('callProc refuse le nom d\'un prototype dcl-pr', () => {
  const ast = parse(`
    dcl-pr ext extpgm('EXT');
      x int(10);
    end-pr;
  `);
  assert.throws(() => new Interpreter().callProc(ast, 'ext', [1]), /Procédure non trouvée: ext/);
});
