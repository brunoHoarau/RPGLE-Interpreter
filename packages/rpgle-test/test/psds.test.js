import { describe, it, expect } from 'vitest';
import path from 'node:path';
import { rpg } from '../src/index.js';

const psdsFx = path.join(__dirname, 'fixtures', 'psds.rpgle');

describe('option jobContext (PSDS)', () => {
  it('fournit le nom du job et de l\'utilisateur, *PROC vient du fichier', async () => {
    const result = await rpg.load(psdsFx, { jobContext: { jobName: 'batch1', jobUser: 'tester' } }).call({});
    expect(result.output).toEqual(['PSDS', 'BATCH1', 'TESTER']);
  });

  it('sans option, valeurs par défaut', async () => {
    const result = await rpg.load(psdsFx).call({});
    expect(result.output).toEqual(['PSDS', 'QDFTJOBD', 'QUSER']);
  });
});
