import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { rpg } from '../src/index.js';
import { dedupeScreens } from '../src/trace.js';

const fixture = path.join(__dirname, 'fixtures', 'double.rpgle');
const tmp = path.join(os.tmpdir(), `rpgle-trace-${process.pid}.jsonl`);

afterEach(() => {
  delete process.env.RPGLE_TRACE_FILE;
  fs.rmSync(tmp, { force: true });
});

describe('trace des écrans (RPGLE_TRACE_FILE)', () => {
  it("n'écrit rien quand la variable est absente", async () => {
    await rpg.load(fixture).call({ A: 1 });
    expect(fs.existsSync(tmp)).toBe(false);
  });

  it('ajoute une ligne JSON par call', async () => {
    process.env.RPGLE_TRACE_FILE = tmp;
    const pgm = rpg.load(fixture);
    await pgm.call({ A: 1 });
    await pgm.call({ A: 2 });
    const lines = fs.readFileSync(tmp, 'utf8').trim().split('\n').map(l => JSON.parse(l));
    expect(lines).toEqual([
      { program: 'double.rpgle', screens: [] },
      { program: 'double.rpgle', screens: [] },
    ]);
  });
});

describe('dedupeScreens', () => {
  const a = { file: 'F', format: 'R1', fields: [{ name: 'X', value: '1' }], constants: [] };
  const b = { ...a, fields: [{ name: 'X', value: '2' }] };

  it('fusionne deux entrées consécutives identiques (show puis input d\'un EXFMT)', () => {
    expect(dedupeScreens([a, structuredClone(a), b, b])).toEqual([a, b]);
  });

  it('garde un écran identique séparé par un autre', () => {
    expect(dedupeScreens([a, b, a])).toEqual([a, b, a]);
  });
});
