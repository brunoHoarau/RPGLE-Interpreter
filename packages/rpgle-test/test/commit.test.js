import { describe, it, expect } from 'vitest';
import path from 'node:path';
import { rpg } from '../src/index.js';

const source = path.join(__dirname, 'fixtures', 'rolbk.rpgle');
const clients = () => ({
  format: 'CLIENTSF', keys: ['NUMCLI'],
  columns: [{ name: 'NUMCLI', type: 'int(10)' }, { name: 'NOM', type: 'char(10)' }],
  data: [{ NUMCLI: 1, NOM: 'ANCIEN' }],
});

describe('COMMIT / ROLBK', () => {
  it('pgm.table() montre les données d\'origine après ROLBK', async () => {
    const pgm = rpg.load(source, { tables: { CLIENTS: clients() } });
    await pgm.call({});
    expect(pgm.table('CLIENTS')[0].NOM).toBe('ANCIEN');
  });

  it('commitmentControl: false : ROLBK et fichier COMMIT échouent', async () => {
    const pgm = rpg.load(source, { tables: { CLIENTS: clients() }, commitmentControl: false });
    await expect(pgm.call({})).rejects.toThrow(/engagement/i);
  });
});
