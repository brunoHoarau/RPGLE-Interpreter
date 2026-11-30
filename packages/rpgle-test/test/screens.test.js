import { describe, it, expect } from 'vitest';
import path from 'node:path';
import { rpg } from '../src/index.js';

const saisie = path.join(__dirname, 'fixtures', 'saisie.rpgle');
const displays = {
  ECRAN: {
    formats: {
      SAISIE: { fields: [{ name: 'CODE', usage: 'B', type: 'char(6)', row: 3, col: 10 }] },
    },
  },
};

describe('scénario d\'écrans', () => {
  it('la saisie scriptée alimente la variable du programme', async () => {
    const pgm = rpg.load(saisie, { displays, screens: [{ format: 'SAISIE', fields: { CODE: 'a100' } }] });
    const result = await pgm.call();
    expect(result.output).toEqual(['Code A100']);
  });

  it('refuse une étape non consommée', async () => {
    const pgm = rpg.load(saisie, {
      displays,
      screens: [{ format: 'SAISIE', fields: { CODE: 'A1' } }, { format: 'SAISIE' }, { format: 'SAISIE' }],
    });
    await expect(pgm.call()).rejects.toThrow('scénario d\'écrans : 2 étape(s) non consommée(s)');
  });

  it('propage l\'erreur du terminal quand aucune étape n\'est prévue', async () => {
    const pgm = rpg.load(saisie, { displays, screens: [] });
    await expect(pgm.call()).rejects.toThrow('aucune saisie prévue pour le format SAISIE');
  });

  it('propage l\'erreur de format inattendu sans la masquer par "non consommée"', async () => {
    const pgm = rpg.load(saisie, { displays, screens: [{ format: 'AUTRE' }, { format: 'SAISIE' }] });
    const error = await pgm.call().catch(e => e);
    expect(error.message).toContain('prévue pour le format AUTRE mais l\'écran affiche SAISIE');
    expect(error.message).not.toContain('non consommée');
  });

  it('shown contient les écrans vus du dernier call, vide avant', async () => {
    const pgm = rpg.load(saisie, { displays, screens: [{ format: 'SAISIE', fields: { CODE: 'x' } }] });
    expect(pgm.shown).toEqual([]);
    await pgm.call();
    expect(pgm.shown.map(s => s.format)).toEqual(['SAISIE', 'SAISIE']);   // EXFMT : affichage puis attente de saisie
    const again = rpg.load(saisie, { displays, screens: [{ format: 'SAISIE' }] });
    await again.call();
    await again.call();
    expect(again.shown).toHaveLength(2);
  });

  it('accepte les définitions d\'écrans depuis le dossier context', async () => {
    {
      const fs = await import('node:fs');
      const os = await import('node:os');
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rpgctx-'));
      fs.writeFileSync(path.join(dir, 'displays.json'), JSON.stringify(displays));
      const pgm = rpg.load(saisie, { context: dir, screens: [{ format: 'SAISIE', fields: { CODE: 'z9' } }] });
      expect((await pgm.call()).output).toEqual(['Code Z9']);
    }
  });
});

describe('horloge des écrans', () => {
  it('option clock fige les zones système DATE', async () => {
    const withDate = {
      ECRAN: { formats: { SAISIE: { fields: [
        { name: 'CODE', usage: 'B', type: 'char(6)', row: 3, col: 10 },
        { system: 'DATE', usage: 'O', row: 1, col: 70, editCode: 'Y' },
      ] } } },
    };
    const pgm = rpg.load(saisie, { displays: withDate, screens: [{ format: 'SAISIE', fields: { CODE: 'A1' } }], clock: () => new Date(2026, 2, 4, 14, 5, 9) });
    await pgm.call();
    expect(pgm.shown[0].fields.find(f => f.name === '*DATE').value).toBe('04/03/26');
  });
});
