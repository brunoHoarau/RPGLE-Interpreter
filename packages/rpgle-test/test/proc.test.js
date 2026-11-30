import { describe, it, expect } from 'vitest';
import path from 'node:path';
import { rpg } from '../src/index.js';

const service = path.join(__dirname, 'fixtures', 'service.rpgle');

const clients = () => ({
  format: 'CLIENTSF',
  keys: ['NUMCLI'],
  columns: [{ name: 'NUMCLI', type: 'int(10)' }, { name: 'NOM', type: 'char(10)' }],
  data: [{ NUMCLI: 1, NOM: 'DUPONT' }],
});
const load = () => rpg.load(service, { tables: { CLIENTS: clients() }, programs: { CALCTAX: { set: { taxe: 7 } } } });

async function rejects(promise, fragment) {
  if (!fragment) throw new Error('rejects() exige un fragment de message');
  await expect(promise).rejects.toThrow(fragment);
}

describe('pgm.proc', () => {
  it('renvoie la valeur de retour et les paramètres modifiés', async () => {
    const result = await load().proc('ajoute').call({ montant: 10 });
    expect(result.value).toBe(109);
    expect(result.params).toEqual({ MONTANT: 20, BONUS: undefined });
    expect(result.output).toEqual([]);
  });

  it('un paramètre fourni est pris en compte (%PARMS)', async () => {
    const result = await load().proc('ajoute').call({ montant: '10', bonus: 5 });
    expect(result.value).toBe(114);
    expect(result.params.BONUS).toBe(5);
  });

  it('nom de procédure insensible à la casse, variable lisible après appel', async () => {
    const pgm = load();
    await pgm.proc('AJOUTE').call({ montant: 10 });
    expect(pgm.variable('total')).toBe(10);
  });

  it('convertit une date ISO', async () => {
    const result = await load().proc('jour').call({ d: '2024-03-05' });
    expect(result.value.trim()).toBe('2024-03-05');
  });

  it('lit une table par chain', async () => {
    const result = await load().proc('cherche').call({ num: 1 });
    expect(result.value.trim()).toBe('DUPONT');
    expect((await load().proc('cherche').call({ num: 9 })).value.trim()).toBe('ABSENT');
  });

  it('une procédure sans retour renvoie undefined', async () => {
    const pgm = load();
    const result = await pgm.proc('ecrit').call({ num: 2 });
    expect(result.value).toBeUndefined();
    expect(pgm.table('clients')).toHaveLength(2);
  });

  it('espionne un bouchon appelé par la procédure', async () => {
    const pgm = load();
    const result = await pgm.proc('taxe').call({ base: 100 });
    expect(result.value).toBe(7);
    expect(pgm.calls('calctax')).toHaveLength(1);
    expect(pgm.calls('calctax')[0].BASE).toBe(100);
  });

  it('*INZSR est exécuté', async () => {
    const result = await load().proc('ajoute').call({ montant: 0 });
    expect(result.value).toBe(99);
  });

  it('isole deux appels : ni globale ni ligne écrite ne survivent', async () => {
    const pgm = load();
    const proc = pgm.proc('ajoute');
    expect((await proc.call({ montant: 10 })).value).toBe(109);
    expect((await proc.call({ montant: 10 })).value).toBe(109);
    await pgm.proc('ecrit').call({ num: 2 });
    expect(pgm.table('clients')).toHaveLength(2);
    await pgm.proc('ecrit').call({ num: 3 });
    expect(pgm.table('clients')).toHaveLength(2);
    expect((await pgm.proc('cherche').call({ num: 2 })).value.trim()).toBe('ABSENT');
  });

  it('une erreur RPG levée dans la procédure garde son statut', async () => {
    await expect(async () => load().proc('echoue').call()).toThrowRpg('00102');
  });

  it('procédure inconnue : liste celles du programme', async () => {
    await rejects(load().proc('nope').call(), 'procédure NOPE inconnue');
    await rejects(load().proc('nope').call(), 'AJOUTE, CHERCHE, ECRIT, TAXE, JOUR, ECHOUE');
  });

  it('paramètre inconnu', async () => {
    await rejects(load().proc('ajoute').call({ zz: 1 }), 'paramètre zz inconnu');
  });

  it('refuse une valeur décimale invalide comme call()', async () => {
    await rejects(load().proc('ajoute').call({ montant: 'abc' }), 'paramètre MONTANT : valeur décimale invalide "abc"');
  });

  it('un paramètre const revient inchangé', async () => {
    const result = await load().proc('cherche').call({ num: 2 });
    expect(result.params.NUM).toBe(2);
  });

  it('un argument requis omis est refusé', async () => {
    await rejects(load().proc('ajoute').call(), 'Nombre de paramètres incorrect pour ajoute : 0 reçu(s)');
  });

  it('refuse un paramètre structure de données', async () => {
    const ds = path.join(__dirname, 'fixtures', 'ds.rpgle');
    await rejects(rpg.load(ds).proc('prend').call({ c: 'x' }), 'pas encore supporté par callProc');
  });

  it('programme sans procédure', async () => {
    const vide = path.join(__dirname, 'fixtures', 'vide.rpgle');
    await rejects(rpg.load(vide).proc('x').call(), 'aucune');
  });

  it('un appel qui échoue avant exécution efface l’état du précédent', async () => {
    const pgm = load();
    await pgm.proc('ajoute').call({ montant: 10 });
    expect(pgm.variable('total')).toBe(10);
    await rejects(pgm.proc('nope').call(), 'procédure NOPE inconnue');
    expect(() => pgm.variable('total')).toThrow('lecture impossible avant le premier call');
    expect(() => pgm.table('clients')).toThrow('table clients inconnue');
    expect(pgm.calls('calctax')).toEqual([]);
    expect(pgm.shown).toEqual([]);
    expect(pgm.replayScreens).toEqual([]);
  });
});

describe('pgm.proc : paramètres omis', () => {
  it('un paramètre requis du milieu omis est refusé explicitement', async () => {
    await rejects(load().proc('calcremise').call({ code: 'A1', net: 0 }),
      'Paramètre QTE de la procédure calcremise non passé : seuls les derniers paramètres options(*nopass) peuvent être omis');
  });

  it('le dernier paramètre *nopass omis vaut undefined dans params', async () => {
    const r = await load().proc('calcremise').call({ code: 'A1', qte: 3 });
    expect(r.value).toBe(3);
    expect(r.params).toEqual({ CODE: 'A1', QTE: 3, NET: undefined });
  });
});
