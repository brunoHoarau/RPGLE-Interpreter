import { describe, it, expect } from 'vitest';
import path from 'node:path';
import { rpg } from '../src/index.js';

const remise = path.join(__dirname, 'fixtures', 'remise.rpgle');
const ctxDir = path.join(__dirname, 'fixtures', 'ctx');

const clients = () => ({
  format: 'CLIENTSF',
  columns: [{ name: 'NUMCLI', type: 'int(10)' }, { name: 'NOM', type: 'char(10)' }],
  data: [{ NUMCLI: 1, NOM: 'ANCIEN' }],
});

describe('tables et bouchons', () => {
  it('espionne les appels du bouchon, nom insensible à la casse', async () => {
    const pgm = rpg.load(remise, { tables: { CLIENTS: clients() }, programs: { CALCTAX: { returns: undefined, set: { taxe: 20 } } } });
    const result = await pgm.call({ montant: 100, idcli: 5 });
    expect(pgm.calls('calctax')).toHaveLength(1);
    expect(pgm.calls('CALCTAX')[0].BASE).toBe(100);
    expect(result.params.MONTANT).toBe(120);
  });

  it('accepte un ProgramMock complet', async () => {
    const pgm = rpg.load(remise, { tables: { CLIENTS: clients() }, programs: { CALCTAX: { calls: [{ when: { base: 100 }, set: { taxe: 5 } }] } } });
    const result = await pgm.call({ montant: 100 });
    expect(result.params.MONTANT).toBe(105);
  });

  it('lit la table après l\'appel', async () => {
    const pgm = rpg.load(remise, { tables: { CLIENTS: clients() }, programs: { CALCTAX: { set: { taxe: 0 } } } });
    await pgm.call({ montant: 1 });
    expect(pgm.table('clients')).toHaveLength(2);
    expect(pgm.table('CLIENTS')[1].NOM.trim()).toBe('REMISE');
  });

  it('isole deux load avec le même objet tables', async () => {
    const tables = { CLIENTS: clients() };
    const programs = { CALCTAX: { set: { taxe: 0 } } };
    const a = rpg.load(remise, { tables, programs });
    await a.call({ montant: 1 });
    const b = rpg.load(remise, { tables, programs });
    await b.call({ montant: 1 });
    expect(a.table('CLIENTS')).toHaveLength(2);
    expect(b.table('CLIENTS')).toHaveLength(2);
    expect(tables.CLIENTS.data).toHaveLength(1);
  });

  it('calls et table reflètent le dernier call', async () => {
    const pgm = rpg.load(remise, { tables: { CLIENTS: clients() }, programs: { CALCTAX: { set: { taxe: 0 } } } });
    await pgm.call({ montant: 1 });
    await pgm.call({ montant: 2 });
    expect(pgm.calls('CALCTAX')).toHaveLength(1);
    expect(pgm.calls('CALCTAX')[0].BASE).toBe(2);
    expect(pgm.table('CLIENTS')).toHaveLength(2);
  });

  it('table() sur un nom inconnu échoue clairement', async () => {
    const pgm = rpg.load(remise, { tables: { CLIENTS: clients() }, programs: { CALCTAX: { set: { taxe: 0 } } } });
    await pgm.call({ montant: 1 });
    expect(() => pgm.table('X')).toThrow('table X inconnue');
  });

  it('table() avant tout call échoue clairement', () => {
    expect(() => rpg.load(remise).table('CLIENTS')).toThrow('table CLIENTS inconnue');
  });

  it('une clé inutilisée de tables/programs n\'est pas une erreur', async () => {
    const pgm = rpg.load(remise, {
      tables: { CLIENTS: clients(), INUTILE: clients() },
      programs: { CALCTAX: { set: { taxe: 0 } }, JAMAIS: { returns: 1 } },
    });
    await expect(pgm.call({ montant: 1 })).resolves.toBeDefined();
    expect(pgm.calls('JAMAIS')).toEqual([]);
  });

  it('charge un dossier de contexte, surchargé par tables', async () => {
    const pgm = rpg.load(remise, {
      context: ctxDir,
      tables: { CLIENTS: clients() },
      programs: { CALCTAX: { set: { taxe: 0 } } },
    });
    await pgm.call({ montant: 1 });
    expect(pgm.table('AUTRE')).toEqual([{ ID: 1 }]);
    expect(pgm.table('CLIENTS')).toHaveLength(2);
  });
});

describe('espion et validation des bouchons', () => {
  const tables = { CLIENTS: clients() };

  it('les clés de calls() sont en majuscules, quelle que soit la casse déclarée', async () => {
    const pgm = rpg.load(remise, { tables, programs: { CALCTAX: { set: { taxe: 0 } } } });
    await pgm.call({ montant: 3 });
    const call = pgm.calls('CALCTAX')[0];
    expect(call.BASE).toBe(3);
    expect(call.base).toBeUndefined();
  });

  it('calls() sur un bouchon non déclaré échoue clairement', async () => {
    const pgm = rpg.load(remise, { tables, programs: { CALCTAX: { set: { taxe: 0 } } } });
    await pgm.call({ montant: 1 });
    expect(() => pgm.calls('CALCTAXE')).toThrow('bouchon CALCTAXE inconnu : déclarez-le dans programs');
  });

  it('calls() d\'un bouchon déclaré mais jamais appelé renvoie [], même avant tout call', async () => {
    const pgm = rpg.load(remise, { tables, programs: { CALCTAX: { set: { taxe: 0 } }, JAMAIS: { returns: 1 } } });
    expect(pgm.calls('jamais')).toEqual([]);
    await pgm.call({ montant: 1 });
    expect(pgm.calls('JAMAIS')).toEqual([]);
  });

  it.each([
    [{ return: 5 }, 'bouchon CALCTAX : clé inconnue "return"'],
    [{ retruns: 5 }, 'bouchon CALCTAX : clé inconnue "retruns"'],
    [{}, 'bouchon CALCTAX : vide'],
  ])('refuse le bouchon %j', (mock, fragment) => {
    expect(() => rpg.load(remise, { programs: { CALCTAX: mock } })).toThrow(fragment);
    expect(() => rpg.load(remise, { programs: { CALCTAX: mock } })).toThrow('returns, set, calls');
  });
});
