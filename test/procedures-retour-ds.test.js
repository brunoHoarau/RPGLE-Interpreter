// Procédures : retour d'une structure de données (LIKEDS en valeur de retour)
const test = require('node:test');
const assert = require('node:assert/strict');
const { run, parse } = require('./helpers');

const MODELE = `
    dcl-ds modele qualified template;
      nom char(10);
      prix packed(7:2);
      jour date(*iso);
    end-ds;
`;

test('retour d\'une DS : x = f() copie les sous-zones', () => {
  const out = run(`${MODELE}
    dcl-ds x likeds(modele);
    x = fabrique();
    dsply %trim(x.nom);
    dsply %char(x.prix);
    dsply %char(x.jour);
    dcl-proc fabrique;
      dcl-pi *n likeds(modele);
      end-pi;
      dcl-ds r likeds(modele);
      r.nom = 'stylo';
      r.prix = 12.5;
      r.jour = d'2024-03-05';
      return r;
    end-proc;
  `);
  assert.deepEqual(out, ['stylo', '12.50', '2024-03-05']);
});

test('copie indépendante : modifier x ne change pas le retour suivant', () => {
  const out = run(`${MODELE}
    dcl-ds x likeds(modele);
    dcl-ds y likeds(modele);
    x = lire();
    x.nom = 'change';
    y = lire();
    dsply %trim(x.nom);
    dsply %trim(y.nom);
    dcl-ds glob likeds(modele);
    dcl-proc lire;
      dcl-pi *n likeds(modele);
      end-pi;
      glob.nom = 'global';
      return glob;
    end-proc;
  `);
  assert.deepEqual(out, ['change', 'global']);
});

test('deux appels successifs et paramètres en plus', () => {
  const out = run(`${MODELE}
    dcl-ds a likeds(modele);
    dcl-ds b likeds(modele);
    a = cree('un' : 1.5);
    b = cree('deux' : 2.5);
    dsply %trim(a.nom) + ' ' + %char(a.prix);
    dsply %trim(b.nom) + ' ' + %char(b.prix);
    dcl-proc cree;
      dcl-pi *n likeds(modele);
        n char(10) const;
        p packed(7:2) value;
      end-pi;
      dcl-ds r likeds(modele);
      r.nom = n;
      r.prix = p;
      return r;
    end-proc;
  `);
  assert.deepEqual(out, ['un 1.50', 'deux 2.50']);
});

test('prototype séparé (dcl-pr) et appel avant la définition', () => {
  const out = run(`${MODELE}
    dcl-pr fab likeds(modele);
      n char(10) const;
    end-pr;
    dcl-ds x likeds(modele);
    x = fab('abc');
    dsply %trim(x.nom);
    dcl-proc fab;
      dcl-pi *n likeds(modele);
        n char(10) const;
      end-pi;
      dcl-ds r likeds(modele);
      r.nom = n;
      return r;
    end-proc;
  `);
  assert.deepEqual(out, ['abc']);
});

test('prototype en forme courte et DS modèle non TEMPLATE', () => {
  const out = run(`
    dcl-ds m qualified;
      a char(3);
    end-ds;
    dcl-pr fab likeds(m) end-pr;
    dcl-ds x likeds(m);
    x = fab();
    dsply x.a;
    dcl-proc fab;
      dcl-pi *n likeds(m);
      end-pi;
      return m;
    end-proc;
  `.replace('return m;', "m.a = 'xyz'; return m;"));
  assert.deepEqual(out, ['xyz']);
});

test('procédure appelée comme instruction : valeur ignorée', () => {
  const out = run(`${MODELE}
    fab();
    dsply 'ok';
    dcl-proc fab;
      dcl-pi *n likeds(modele);
      end-pi;
      dcl-ds r likeds(modele);
      return r;
    end-proc;
  `);
  assert.deepEqual(out, ['ok']);
});

test('retour d\'une DS de même racine que la cible : x issue de LIKEDS du modèle', () => {
  const out = run(`
    dcl-ds m qualified;
      a char(3);
      b int(10);
    end-ds;
    dcl-ds autre likeds(m);
    dcl-ds x likeds(m);
    autre.a = 'k';
    autre.b = 7;
    x = prends();
    dsply %trim(x.a) + %char(x.b);
    dcl-proc prends;
      dcl-pi *n likeds(m);
      end-pi;
      return autre;
    end-proc;
  `);
  assert.deepEqual(out, ['k7']);
});

test('refus : f() utilisée dans une expression autre qu\'une affectation', () => {
  assert.throws(() => run(`${MODELE}
    dcl-s t char(10);
    t = fab();
    dcl-proc fab;
      dcl-pi *n likeds(modele);
      end-pi;
      dcl-ds r likeds(modele);
      return r;
    end-proc;
  `), /structure de données.*affectation/i);
  assert.throws(() => run(`${MODELE}
    dsply %trim(fab().nom);
    dcl-proc fab;
      dcl-pi *n likeds(modele);
      end-pi;
      dcl-ds r likeds(modele);
      return r;
    end-proc;
  `), /Expression inattendue/i);
});

test('refus : modèle inconnu, DIM, LIKEREC en retour', () => {
  assert.throws(() => parse(`dcl-proc p; dcl-pi *n likeds(inconnu); end-pi; end-proc;`), /INCONNU.*structure de données/i);
  assert.throws(() => parse(`${MODELE} dcl-proc p; dcl-pi *n likeds(modele) dim(3); end-pi; end-proc;`), /DIM.*pas encore support/i);
  assert.throws(() => parse(`dcl-proc p; dcl-pi *n likerec(f); end-pi; end-proc;`), /pas encore support/i);
});

test('refus : RETURN d\'une DS de forme différente ou d\'une valeur non DS', () => {
  const prog = ret => `${MODELE}
    dcl-ds autre qualified;
      z int(10);
    end-ds;
    dcl-s n int(10);
    dcl-ds x likeds(modele);
    x = fab();
    dcl-proc fab;
      dcl-pi *n likeds(modele);
      end-pi;
      return ${ret};
    end-proc;
  `;
  assert.throws(() => run(prog('autre')), /structure de données|même forme|filiation/i);
  assert.throws(() => run(prog('n')), /structure de données/i);
});

test('refus : affectation du retour à une DS de forme différente', () => {
  assert.throws(() => run(`${MODELE}
    dcl-ds autre qualified;
      z int(10);
    end-ds;
    autre = fab();
    dcl-proc fab;
      dcl-pi *n likeds(modele);
      end-pi;
      dcl-ds r likeds(modele);
      return r;
    end-proc;
  `), /disposition/i);
});

test('DS texte (sous-zones toutes CHAR) renvoyée et copiée', () => {
  const out = run(`
    dcl-ds m qualified;
      a char(3);
      b char(2);
    end-ds;
    dcl-ds x likeds(m);
    x = fab();
    dsply %trim(x.a) + '-' + %trim(x.b);
    dcl-proc fab;
      dcl-pi *n likeds(m);
      end-pi;
      dcl-ds r likeds(m);
      r.a = 'abc';
      r.b = 'de';
      return r;
    end-proc;
  `);
  assert.deepEqual(out, ['abc-de']);
});
