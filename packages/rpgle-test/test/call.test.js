import { describe, it, expect } from 'vitest';
import path from 'node:path';
import { rpg } from '../src/index.js';

const fixture = path.join(__dirname, 'fixtures', 'double.rpgle');

describe('pgm.call', () => {
  it('renvoie les paramètres finaux et les DSPLY', async () => {
    const result = await rpg.load(fixture).call({ A: 5.5 });
    expect(result.params.A).toBe(11);
    expect(result.output).toEqual(['ok']);
  });
});
