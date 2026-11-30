import { describe, it, expect } from 'vitest';
import path from 'node:path';
import { rpg } from '../src/index.js';

const fixture = path.join(__dirname, 'fixtures', 'session.rpgle');

const clients = () => ({
  format: 'CLIENTSF',
  keys: ['NUMCLI'],
  columns: [{ name: 'NUMCLI', type: 'int(10)' }, { name: 'NOM', type: 'char(10)' }],
  data: [{ NUMCLI: 1, NOM: 'DUPONT' }],
});
const load = () => rpg.load(fixture, { tables: { CLIENTS: clients() }, programs: { CALCTAX: { set: { taxe: 7 } } } });

async function rejects(promise, fragment) {
  if (!fragment) throw new Error('rejects() exige un fragment de message');
  await expect(promise).rejects.toThrow(fragment);
}

describe('pgm.session', () => {
  it('une globale modifiée par un appel est vue par les suivants', async () => {
    const session = load().session();
    expect((await session.proc('compte').call({ pas: 1 })).value).toBe(1);
    expect((await session.proc('compte').call({ pas: 1 })).value).toBe(2);
    expect((await session.proc('compte').call({ pas: 1 })).value).toBe(3);
    expect(session.variable('total')).toBe(3);
    session.close();
  });

  it('sans session le compteur repart de zéro à chaque appel', async () => {
    const pgm = load();
    expect((await pgm.proc('compte').call({ pas: 1 })).value).toBe(1);
    expect((await pgm.proc('compte').call({ pas: 1 })).value).toBe(1);
  });

  it('deux sessions du même programme sont indépendantes', async () => {
    const pgm = load();
    const a = pgm.session();
    const b = pgm.session();
    await a.proc('compte').call({ pas: 5 });
    await a.proc('ecrit').call({ num: 2 });
    expect((await b.proc('compte').call({ pas: 1 })).value).toBe(1);
    expect(b.table('CLIENTS')).toHaveLength(1);
    expect(a.table('CLIENTS')).toHaveLength(2);
    a.close();
    b.close();
  });

  it('table() voit les écritures cumulées de la session', async () => {
    const session = load().session();
    await session.proc('ecrit').call({ num: 2 });
    await session.proc('ecrit').call({ num: 3 });
    expect(session.table('clients').map(r => r.NUMCLI)).toEqual([1, 2, 3]);
    expect(() => session.table('X')).toThrow('table X inconnue');
    session.close();
  });

  it('calls() cumule les appels de bouchon', async () => {
    const session = load().session();
    await session.proc('compte').call({ pas: 1 });
    await session.proc('compte').call({ pas: 2 });
    expect(session.calls('calctax')).toHaveLength(2);
    expect(() => session.calls('nope')).toThrow('bouchon nope inconnu');
    session.close();
  });

  it('output cumule les DSPLY, chaque appel renvoie les siens', async () => {
    const session = load().session();
    const first = await session.proc('compte').call({ pas: 1 });
    const second = await session.proc('compte').call({ pas: 2 });
    expect(first.output).toEqual(['1']);
    expect(second.output).toEqual(['3']);
    expect(session.output).toEqual(['1', '3']);
    session.close();
  });

  it('close puis proc().call : session fermée ; close idempotent', async () => {
    const session = load().session();
    await session.proc('compte').call({ pas: 1 });
    session.close();
    session.close();
    await rejects(session.proc('compte').call({ pas: 1 }), 'session fermée');
  });

  it('procédure ou paramètre inconnu : mêmes erreurs que pgm.proc', async () => {
    const session = load().session();
    await rejects(session.proc('nope').call(), 'procédure NOPE inconnue');
    await rejects(session.proc('compte').call({ zzz: 1 }), 'paramètre zzz inconnu');
    session.close();
  });

  it('une erreur RPG n\'invalide pas la session : l\'état est conservé', async () => {
    const session = load().session();
    await session.proc('compte').call({ pas: 1 });
    await rejects(session.proc('echoue').call(), 'zéro');
    expect((await session.proc('compte').call({ pas: 1 })).value).toBe(3);
    session.close();
  });
});

describe('session.variable avant le premier call', () => {
  it('dit que la lecture est impossible, pas que la variable est inconnue', () => {
    const session = load().session();
    expect(() => session.variable('total')).toThrow('lecture impossible avant le premier call');
    session.close();
  });
});
