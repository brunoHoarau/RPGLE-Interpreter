import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { rpg } from '../src/index.js';
import { createScreens } from '../src/screens.js';

const fixture = path.join(__dirname, 'fixtures', 'double.rpgle');
const saisie = path.join(__dirname, 'fixtures', 'saisie.rpgle');
const displays = {
  ECRAN: { formats: { SAISIE: { fields: [{ name: 'CODE', usage: 'B', type: 'char(6)', row: 3, col: 10 }] } } },
};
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

describe('écrans de rejeu (un par EXFMT)', () => {
  const pgm = (n) => rpg.load(saisie, { displays, screens: Array.from({ length: n }, () => ({ format: 'SAISIE', fields: { CODE: 'A1' } })) });

  it('un seul EXFMT : shown a 2 entrées, replayScreens 1', async () => {
    const p = pgm(1);
    await p.call();
    expect(p.shown.length).toBe(2);
    expect(p.replayScreens.length).toBe(1);
  });

  it('deux EXFMT consécutifs à écran identique : 2 écrans rejoués', async () => {
    const p = rpg.load(path.join(__dirname, 'fixtures', 'saisie2.rpgle'), { displays, screens: [{ format: 'SAISIE', fields: { CODE: 'A1' } }, { format: 'SAISIE', fields: { CODE: 'A1' } }] });
    await p.call();
    expect(p.shown.length).toBe(4);
    expect(p.replayScreens.length).toBe(2);
  });

  it('la trace contient les écrans de rejeu', async () => {
    process.env.RPGLE_TRACE_FILE = tmp;
    await pgm(1).call();
    const line = JSON.parse(fs.readFileSync(tmp, 'utf8').trim());
    expect(line.screens.length).toBe(1);
  });

  it("la trace d'une fenêtre garde l'écran dessous (underlying)", async () => {
    process.env.RPGLE_TRACE_FILE = tmp;
    const fenetres = {
      ECRAN: {
        formats: {
          SAISIE: displays.ECRAN.formats.SAISIE,
          POPUP: { window: { row: 5, col: 10, height: 8, width: 40, title: 'Choix' }, fields: [{ name: 'CHOIX', usage: 'B', type: 'char(2)', row: 2, col: 4 }] },
        },
      },
    };
    await rpg.load(path.join(__dirname, 'fixtures', 'fenetre.rpgle'), {
      displays: fenetres,
      screens: [{ format: 'SAISIE', fields: { CODE: 'A1' } }, { format: 'POPUP', fields: { CHOIX: '01' } }],
    }).call();
    const line = JSON.parse(fs.readFileSync(tmp, 'utf8').trim());
    expect(line.screens.length).toBe(2);
    expect(line.screens[1].window).toMatchObject({ row: 5, col: 10, title: 'Choix' });
    expect(line.screens[1].underlying.format).toBe('SAISIE');
  });

  it("une erreur d'écriture de trace ne masque pas le résultat du call", async () => {
    process.env.RPGLE_TRACE_FILE = path.join(os.tmpdir(), 'rpgle-absent-dir-xyz', 't.jsonl');
    const result = await rpg.load(fixture).call({ A: 1 });
    expect(result.output).toEqual(['ok']);
  });

  it("le réaffichage (show) avec message d'erreur reste un écran distinct", () => {
    const screens = createScreens([{ format: 'SAISIE' }, { format: 'SAISIE' }]);
    const first = { file: 'F', format: 'SAISIE', fields: [], constants: [] };
    const again = { ...first, message: 'Erreur' };
    screens.record.show(first);
    screens.record.input(first);
    screens.record.show(again);
    expect(screens.replay).toEqual([first, again]);
  });
});
