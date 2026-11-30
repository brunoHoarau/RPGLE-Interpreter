import { describe, it, expect, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { rpg } from '../src/index.js';

const liste = path.join(__dirname, 'fixtures', 'liste.rpgle');
const context = path.join(__dirname, 'fixtures', 'ddsctx');
const clock = () => new Date(2026, 2, 4, 14, 5, 9);
const load = screens => rpg.load(liste, { context, screens, clock });
const sortir = { format: 'CTLCLI', key: 'F3' };

describe('écrans DDS : liste, confirmation, sélection', () => {
  it('option 4 puis O : la fenêtre de confirmation s\'affiche sur la liste, le client est supprimé', async () => {
    const pgm = load([
      { format: 'CTLCLI', lines: [{ where: { CLIID: 'C002' }, fields: { OPT: '4' } }] },
      { format: 'POPUP', fields: { CONF: 'O' } },
      sortir,
    ]);
    await pgm.call();
    const popup = pgm.shown.filter(s => s.format === 'POPUP').pop();
    expect(popup.window).toMatchObject({ row: 5, col: 10, height: 8, width: 40 });
    expect(popup.underlying.format).toBe('CTLCLI');
    expect(popup.underlying.subfile.rows).toHaveLength(3);
    // zones relatives à la fenêtre (5, 10) : CONF en (4, 3) -> (8, 12) ; constante en (2, 3) -> (6, 12)
    expect(popup.fields.find(f => f.name === 'CONF')).toMatchObject({ row: 8, col: 12 });
    expect(popup.constants.find(c => c.text.startsWith('Supprimer'))).toMatchObject({ row: 6, col: 12 });
    expect(pgm.table('CLIENTS').map(r => r.CLIID.trim())).toEqual(['C001', 'C003']);
    const last = pgm.shown[pgm.shown.length - 1];
    expect(last.subfile.rows.map(r => r.fields.find(f => f.name === 'CLIID').value.trim())).toEqual(['C001', 'C003']);
  });

  it('réponse N : rien n\'est supprimé', async () => {
    const pgm = load([
      { format: 'CTLCLI', lines: [{ where: { CLIID: 'C002' }, fields: { OPT: '4' } }] },
      { format: 'POPUP', fields: { CONF: 'N' } },
      sortir,
    ]);
    await pgm.call();
    expect(pgm.table('CLIENTS')).toHaveLength(3);
  });

  it('saisie X hors VALUES : le scénario échoue', async () => {
    const pgm = load([
      { format: 'CTLCLI', lines: [{ where: { CLIID: 'C002' }, fields: { OPT: '4' } }] },
      { format: 'POPUP', fields: { CONF: 'X' } },
      sortir,
    ]);
    await expect(pgm.call()).rejects.toThrow('saisie refusée par l\'écran');
  });

  it('F4 : fenêtre de sélection avec son sous-fichier, le client choisi est renvoyé', async () => {
    const pgm = load([
      { format: 'CTLCLI', key: 'F4' },
      { format: 'CTLSEL', lines: [{ where: { SCODE: 'C003' }, fields: { SELOPT: '1' } }] },
      sortir,
    ]);
    const result = await pgm.call();
    expect(result.output).toEqual(['Choix : C003']);
    const sel = pgm.shown.filter(s => s.format === 'CTLSEL').pop();
    expect(sel.window).toMatchObject({ row: 4, col: 8, height: 12, width: 40 });
    expect(sel.underlying.format).toBe('CTLCLI');
    expect(sel.subfile.rows).toHaveLength(3);
    // ligne 3 de la fenêtre en (4, 8) -> ligne 6 ; SELOPT en colonne 2 -> 9
    expect(sel.subfile.rows[0].fields.find(f => f.name === 'SELOPT')).toMatchObject({ row: 6, col: 9 });
  });

  it('DATE et TIME suivent l\'horloge figée ; BLANKFMT n\'altère pas l\'écran', async () => {
    const pgm = load([sortir]);
    await pgm.call();
    const first = pgm.shown.find(s => s.format === 'CTLCLI');
    expect(first.fields.find(f => f.name === '*DATE').value).toBe('04/03/26');
    expect(first.fields.find(f => f.name === '*TIME').value).toBe('14:05:09');
    expect(pgm.shown.some(s => s.format === 'BLANKFMT')).toBe(false);
  });
});

describe('avertissements du contexte', () => {
  it('displays.json qui redéfinit un fichier DDS : avertissement affiché par console.warn', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rpgle-warn-'));
    fs.copyFileSync(path.join(context, 'liste.dspf'), path.join(dir, 'liste.dspf'));
    fs.copyFileSync(path.join(context, 'tables.json'), path.join(dir, 'tables.json'));
    fs.writeFileSync(path.join(dir, 'displays.json'), JSON.stringify({ LISTE: { formats: { F1: { fields: [] } } } }));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      rpg.load(liste, { context: dir, clock });
      expect(warn.mock.calls.some(c => /Avertissement : .*LISTE/i.test(c[0]))).toBe(true);
    } finally {
      warn.mockRestore();
    }
  });
});
