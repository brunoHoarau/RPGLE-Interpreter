import { describe, it, expect } from 'vitest';
import path from 'node:path';
import { rpg } from '../src/index.js';

const file = path.join(__dirname, 'fixtures', 'bouchon.rpgle');

describe('bouchon de procédure locale (option procedures)', () => {
  it('sans bouchon la vraie procédure s’exécute', async () => {
    const { value } = await rpg.load(file).proc('facture').call({ ht: 100 });
    expect(value).toBe(121);
  });

  it('la fonction du bouchon remplace la procédure, ses paramètres sont nommés en majuscules', async () => {
    const seen = [];
    const pgm = rpg.load(file, { procedures: { taxe: params => { seen.push(params); return 50; } } });
    const { value } = await pgm.proc('facture').call({ ht: 100 });
    expect(value).toBe(151);
    expect(seen).toEqual([{ BASE: 100 }]);
  });

  it('le bouchon peut modifier un paramètre par référence', async () => {
    const pgm = rpg.load(file, { procedures: { majore: params => { params.TOTAL = 1000; } } });
    const { value } = await pgm.proc('facture').call({ ht: 100 });
    expect(value).toBe(1000);
  });

  it('calls(nom) liste les appels du bouchon, insensible à la casse, remis à zéro à chaque call', async () => {
    const pgm = rpg.load(file, { procedures: { taxe: () => 1, majore: () => {} } });
    await pgm.proc('facture').call({ ht: 10 });
    expect(pgm.calls('TAXE')).toEqual([{ BASE: 10 }]);
    expect(pgm.calls('majore')).toEqual([{ TOTAL: 11 }]);
    await pgm.proc('facture').call({ ht: 20 });
    expect(pgm.calls('taxe')).toEqual([{ BASE: 20 }]);
  });

  it('dans une session, les appels s’accumulent', async () => {
    const pgm = rpg.load(file, { procedures: { taxe: () => 0 } });
    const session = pgm.session();
    await session.proc('facture').call({ ht: 1 });
    await session.proc('facture').call({ ht: 2 });
    expect(session.calls('taxe')).toEqual([{ BASE: 1 }, { BASE: 2 }]);
    session.close();
  });

  it('refuse un bouchon qui n’est pas une fonction ou une procédure inconnue', async () => {
    expect(() => rpg.load(file, { procedures: { taxe: 5 } })).toThrow(/taxe.*fonction/);
    await expect(rpg.load(file, { procedures: { zzz: () => 1 } }).proc('facture').call({ ht: 1 })).rejects.toThrow(/ZZZ/);
  });

  it('calls refuse un nom ni bouchon de programme ni bouchon de procédure', () => {
    expect(() => rpg.load(file).calls('taxe')).toThrow(/inconnu/);
  });
});
