import { describe, it, expect } from 'vitest';
import path from 'node:path';
import { rpg } from '../src/index.js';

const fixture = path.join(__dirname, 'fixtures', 'double.rpgle');
const echo = path.join(__dirname, 'fixtures', 'echo.rpgle');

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
});
