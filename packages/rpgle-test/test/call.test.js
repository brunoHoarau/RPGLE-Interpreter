import { describe, it, expect } from 'vitest';
import path from 'node:path';
import { rpg } from '../src/index.js';

const fixture = path.join(__dirname, 'fixtures', 'double.rpgle');
const echo = path.join(__dirname, 'fixtures', 'echo.rpgle');
const dateFx = path.join(__dirname, 'fixtures', 'date.rpgle');
const parmsFx = path.join(__dirname, 'fixtures', 'parms.rpgle');
const varsFx = path.join(__dirname, 'fixtures', 'vars.rpgle');

describe('pgm.call', () => {
  it('renvoie les paramètres finaux et les DSPLY', async () => {
    const result = await rpg.load(fixture).call({ A: 5.5 });
    expect(result.params.A).toBe(11);
    expect(result.output).toEqual(['ok']);
  });

  it('refuse un paramètre inconnu', async () => {
    await expect(rpg.load(fixture).call({ Z: 1 })).rejects.toThrow('paramètre Z inconnu');
  });

  it('convertit une chaîne en nombre pour un paramètre numérique', async () => {
    const result = await rpg.load(echo).call({ N: '7.5', T: 'abc' });
    expect(result.params.N).toBe(7.5);
    expect(result.output).toEqual(['7.5', 'abc']);
  });

  it('donne la valeur par défaut du type à un paramètre absent', async () => {
    const result = await rpg.load(echo).call({});
    expect(result.params.N).toBe(0);
    expect(result.params.T).toBe('     ');
    expect(result.output).toEqual(['0', '']);
  });

  it('renvoie un paramètre packed sous forme de number JS', async () => {
    const result = await rpg.load(fixture).call({ A: 5.5 });
    expect(typeof result.params.A).toBe('number');
  });

  it('refuse une chaîne non décimale pour un paramètre numérique', async () => {
    await expect(rpg.load(echo).call({ N: 'abc' })).rejects.toThrow('paramètre N : valeur décimale invalide "abc"');
    await expect(rpg.load(echo).call({ N: '1e5' })).rejects.toThrow('valeur décimale invalide "1e5"');
  });

  it('laisse le moteur appliquer le défaut à un paramètre DATE ou indicateur omis', async () => {
    const result = await rpg.load(dateFx).call({});
    expect(result.output).toEqual(['0001-01-01', '0']);
  });

  it('convertit une chaîne ISO pour un paramètre DATE', async () => {
    const result = await rpg.load(dateFx).call({ D: '2026-11-29', I: true });
    expect(result.output).toEqual(['2026-11-29', '1']);
  });

  it('refuse une chaîne qui n est pas une date ISO valide', async () => {
    await expect(rpg.load(dateFx).call({ D: '29/11/2026' })).rejects.toThrow('paramètre D : valeur DATE invalide "29/11/2026"');
  });

  it('%PARMS compte les paramètres fournis', async () => {
    expect((await rpg.load(parmsFx).call({})).output).toEqual(['0']);
    expect((await rpg.load(parmsFx).call({ A: 1 })).output).toEqual(['1']);
    expect((await rpg.load(parmsFx).call({ A: 1, B: 2 })).output).toEqual(['2']);
  });

  it('un échec de parse ne laisse pas l état du call précédent', async () => {
    const pgm = rpg.load(echo);
    await pgm.call({});
    pgm.source = 'dcl-s ;;; ???';
    await expect(pgm.call({})).rejects.toThrow();
    expect(pgm.shown).toEqual([]);
    expect(() => pgm.variable('N')).toThrow('avant le premier call');
  });
});

describe('pgm.variable', () => {
  it('lit une variable globale après le call, sans tenir compte de la casse', async () => {
    const pgm = rpg.load(varsFx);
    await pgm.call({});
    expect(pgm.variable('total')).toBe(12.5);
    expect(pgm.variable('TOTAL')).toBe(12.5);
    expect(pgm.variable('Label')).toBe('ab   ');
  });

  it('rend une DS texte comme un objet comparable par toEqual', async () => {
    const pgm = rpg.load(path.join(__dirname, 'fixtures', 'dstexte.rpgle'));
    await pgm.call({});
    expect(pgm.variable('enreg')).toEqual({ x: 'ABCD', y: 'EFG' });
  });

  it('refuse un nom inconnu', async () => {
    const pgm = rpg.load(varsFx);
    await pgm.call({});
    expect(() => pgm.variable('nope')).toThrow('variable NOPE inconnue');
  });

  it('refuse la lecture avant tout call', () => {
    expect(() => rpg.load(varsFx).variable('total')).toThrow('variable TOTAL : lecture impossible avant le premier call');
  });
});
