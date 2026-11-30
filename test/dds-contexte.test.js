// Contexte : découverte des fichiers écran DDS (*.dspf) à côté de tables.json
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { loadContextFromFolder } = require(path.join(__dirname, '..', 'out', 'context'));

const DSPF = (zoneType = '') => [
  '     A          R ECRAN1',
  '     A            CODE      R        B  5 10REFFLD(CODE *LIBL/CLIREF)',
  '     A                                  1  2\'Titre\'',
].join('\n') + '\n';
const tables = type => ({ CLIREF: { schema: { CODE: type }, data: [] } });

function withFolder(files, fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rpgle-dds-'));
  try {
    for (const [name, content] of Object.entries(files)) {
      fs.writeFileSync(path.join(dir, name), typeof content === 'string' ? content : JSON.stringify(content));
    }
    return fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('.dspf + tables.json : le fichier écran est dans le contexte, nommé en majuscules', () => {
  withFolder({ 'tables.json': tables('DECIMAL(5,0)'), 'saisie.dspf': DSPF() }, dir => {
    const ctx = loadContextFromFolder(dir);
    assert.deepEqual(Object.keys(ctx.displays), ['SAISIE']);
    assert.equal(ctx.displays.SAISIE.formats.ECRAN1.fields[0].name, 'CODE');
    assert.equal(ctx.warnings, undefined);
  });
});

test('extension .DSPF en majuscules acceptée', () => {
  withFolder({ 'tables.json': tables('CHAR(5)'), 'SAISIE.DSPF': DSPF() }, dir => {
    assert.deepEqual(Object.keys(loadContextFromFolder(dir).displays), ['SAISIE']);
  });
});

test('deux .dspf de noms différents', () => {
  withFolder({ 'tables.json': tables('CHAR(5)'), 'b.dspf': DSPF(), 'a.dspf': DSPF() }, dir => {
    assert.deepEqual(Object.keys(loadContextFromFolder(dir).displays), ['A', 'B']);
  });
});

test('REFFLD sans table dans le contexte : erreur avec le chemin et la ligne', () => {
  withFolder({ 'saisie.dspf': DSPF() }, dir => {
    assert.throws(() => loadContextFromFolder(dir), err =>
      err.message.includes('saisie.dspf') && /ligne 2/.test(err.message) && /CODE.*CLIREF/.test(err.message));
  });
});

test('type de colonne non supporté pour une zone écran : refus précis', () => {
  withFolder({ 'tables.json': tables('DATE'), 'saisie.dspf': DSPF() }, dir => {
    assert.throws(() => loadContextFromFolder(dir), /saisie\.dspf.*type de colonne DATE non supporté pour une zone écran \(REFFLD\)/);
  });
});

test('displays.json l\'emporte sur le .dspf de même nom, avec un avertissement', () => {
  const displays = { SAISIE: { formats: { AUTRE: { constants: [{ row: 1, col: 1, text: 'x' }], fields: [] } } } };
  withFolder({ 'tables.json': tables('CHAR(5)'), 'saisie.dspf': DSPF(), 'displays.json': displays }, dir => {
    const ctx = loadContextFromFolder(dir);
    assert.deepEqual(Object.keys(ctx.displays.SAISIE.formats), ['AUTRE']);
    assert.deepEqual(ctx.warnings, ['fichier écran SAISIE défini dans displays.json et saisie.dspf : displays.json retenu']);
  });
});

test('dossier sans .dspf : contexte inchangé, sans avertissements', () => {
  withFolder({ 'tables.json': tables('CHAR(5)') }, dir => {
    const ctx = loadContextFromFolder(dir);
    assert.deepEqual(ctx.displays, {});
    assert.equal('warnings' in ctx, false);
  });
});
