import { describe, it, expect } from 'vitest';
import path from 'node:path';
import { createRequire } from 'node:module';
const { RpgError } = createRequire(import.meta.url)('../../../out/errors');

function fails(fn, fragment) {
  if (!fragment) throw new Error('fails() exige un fragment de message');
  let error;
  try { fn(); } catch (e) { error = e; }
  expect(error, 'une assertion aurait dû échouer').toBeDefined();
  expect(error, 'erreur inattendue : ' + error).not.toBeInstanceOf(TypeError);
  expect(error.message).toContain(fragment);
}

describe('toEqualRpg', () => {
  it('accepte un décimal', () => {
    expect(120.05).toEqualRpg('120.05');
  });
  it('ignore l\'échelle', () => {
    expect(0).toEqualRpg('0');
    expect(0).toEqualRpg('0.00');
    expect(11).toEqualRpg(11);
  });
  it('refuse 0.1 + 0.2 pour 0.30', () => {
    fails(() => expect(0.1 + 0.2).toEqualRpg('0.30'), 'obtenue "0.30000000000000004"');
  });
  it('compare les chaînes strictement', () => {
    expect('AB').toEqualRpg('AB');
    fails(() => expect('AB  ').toEqualRpg('AB'), 'obtenue "AB  "');
  });
  it('refuse un attendu de plus de 15 chiffres significatifs', () => {
    fails(() => expect(1).toEqualRpg('1.2345678901234567'), 'précision non garantie');
  });
});

describe('toThrowRpg', () => {
  it('passe sur le bon statut (sync)', () => {
    expect(() => { throw new RpgError(102, 'x'); }).toThrowRpg('00102');
  });
  it('passe sur le bon statut (async)', async () => {
    await expect(async () => { throw new RpgError(102, 'x'); }).toThrowRpg('00102');
  });
  it('échoue sur un autre statut', () => {
    fails(() => expect(() => { throw new RpgError(103, 'x'); }).toThrowRpg('00102'), '00103');
  });
  it('échoue sans statut', () => {
    fails(() => expect(() => { throw new Error('x'); }).toThrowRpg('00102'), 'sans code');
  });
  it('échoue si rien n\'est levé', () => {
    fails(() => expect(() => {}).toThrowRpg('00102'), "mais rien n'a été levé");
  });
});
