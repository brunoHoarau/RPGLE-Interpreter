// Test de fumée de media/panel-standalone.html : rendu, saisie, touches, sous-fichier, arrêt
const { test, expect } = require('@playwright/test');
const path = require('path');
const { pathToFileURL } = require('url');

const PAGE = pathToFileURL(path.join(__dirname, '..', 'media', 'panel-standalone.html')).href;
const f = (name, row, col, length, usage = 'B', value = ' '.repeat(length), numeric = false) => ({ name, row, col, length, usage, numeric, value });
const SCREEN = {
  file: 'ECRAN', format: 'CTL1', formats: ['CTL1'],
  fields: [f('CODE', 3, 10, 6), f('QTE', 4, 10, 5, 'B', '00000', true)],
  constants: [{ row: 1, col: 2, text: '<b>gras</b> & é' }],
  subfile: { format: 'SFL1', folded: false, loaded: [], end: 'A suivre...', rows: [
    { rrn: 1, fields: [f('OPT', 6, 3, 1), f('NOM', 6, 7, 6, 'O', 'A001  ')] },
    { rrn: 2, fields: [f('OPT', 7, 3, 1), f('NOM', 7, 7, 6, 'O', 'A002  ')] },
  ] },
};
const post = (page, message) => page.evaluate(m => window.postMessage(m, '*'), message);
const sent = page => page.evaluate(() => window.__sent);

test.beforeEach(async ({ page }) => {
  await page.goto(PAGE);
  await post(page, { type: 'input', screen: SCREEN });
  await expect(page.locator('input.field')).toHaveCount(4);
});

test('texte littéral, filtre numérique, F3 envoie les zones tapées', async ({ page }) => {
  await expect(page.locator('.cell', { hasText: '<b>gras</b> & é' })).toHaveCount(1);   // pas interprété comme HTML
  await expect(page.locator('b')).toHaveCount(0);
  await page.locator('[data-id="CODE"]').fill('abc');
  await page.locator('[data-id="QTE"]').fill('1a2');
  await expect(page.locator('[data-id="QTE"]')).toHaveValue('12');
  await page.keyboard.press('F3');
  expect(await sent(page)).toEqual([{ type: 'input', input: { key: 'F3', fields: { CODE: 'abc', QTE: '12' }, cursor: { row: 4, col: 12 } } }]);
  await expect(page.locator('input.field').first()).toBeDisabled();   // une seule réponse par écran
});

test('Tab passe à la zone suivante ; Maj+F1 envoie F13', async ({ page }) => {
  await expect(page.locator('[data-id="CODE"]')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.locator('[data-id="QTE"]')).toBeFocused();
  await page.keyboard.press('Shift+F1');
  expect((await sent(page))[0].input.key).toBe('F13');
});

test('sous-fichier : une saisie dans la ligne 2 part dans lines avec son rang ; texte de fin affiché', async ({ page }) => {
  await expect(page.locator('.cell', { hasText: 'A suivre...' })).toHaveCount(1);
  await page.locator('[data-id="2:OPT"]').fill('4');
  await page.getByRole('button', { name: 'PgDn' }).click();
  expect(await sent(page)).toEqual([{ type: 'input', input: { key: 'PAGEDOWN', fields: {}, lines: [{ rrn: 2, fields: { OPT: '4' } }], cursor: { row: 7, col: 3 } } }]);
});

test('curseur : position dans la zone, conservée quand un bouton de touche prend le focus', async ({ page }) => {
  await page.locator('[data-id="CODE"]').fill('abcdef');
  await page.locator('[data-id="CODE"]').evaluate(el => el.setSelectionRange(2, 2));
  await page.locator('[data-id="CODE"]').dispatchEvent('keyup');
  await page.getByRole('button', { name: 'F3' }).click();
  expect((await sent(page))[0].input.cursor).toEqual({ row: 3, col: 12 });
});

test('message d\'erreur en ligne 24, bandeau de fin, bouton Arrêter', async ({ page }) => {
  await post(page, { type: 'input', screen: { ...SCREEN, message: 'Touche F6 non autorisée' } });
  await expect(page.locator('.message')).toHaveText('Touche F6 non autorisée');
  await post(page, { type: 'status', kind: 'error', text: 'Erreur : division par zéro' });
  await expect(page.locator('.status')).toHaveText('Erreur : division par zéro');
  await expect(page.locator('input.field').first()).toBeDisabled();
  await page.getByRole('button', { name: 'Arrêter' }).click();
  expect(await sent(page)).toEqual([{ type: 'stop' }]);
});

test('fenêtre : cadre, titre, écran dessous figé, seule la fenêtre est saisissable', async ({ page }) => {
  const below = { file: 'E', format: 'LISTE', fields: [f('NOM', 3, 2, 4)], constants: [{ row: 1, col: 1, text: 'Liste' }] };
  const win = { file: 'E', format: 'POP', window: { row: 5, col: 10, height: 4, width: 20, title: 'Choix' }, underlying: below,
    fields: [f('CONF', 6, 12, 1)], constants: [{ row: 5, col: 10, text: 'Ok ?' }] };
  await post(page, { type: 'input', screen: win });
  await expect(page.locator('input.field')).toHaveCount(1);
  await expect(page.locator('[data-id="CONF"]')).toBeEnabled();
  await expect(page.locator('.window')).toHaveCount(1);
  await expect(page.locator('.window-title')).toHaveText(' Choix ');
  await expect(page.locator('.cell.frozen', { hasText: 'Liste' })).toHaveCount(1);
});

test('attributs : couleurs de la palette, vidéo inverse, soulignement, cadre coloré, écran dessous non atténué', async ({ page }) => {
  const below = { file: 'E', format: 'MENU', fields: [], constants: [{ row: 2, col: 2, text: 'Select one', style: { color: 'BLU' } }] };
  const win = { file: 'E', format: 'POP', window: { row: 5, col: 10, height: 6, width: 40, title: 'Erreur', border: { color: 'RED' } }, underlying: below,
    fields: [{ ...f('CONF', 6, 12, 1), style: { color: 'YLW', attrs: ['UL'] } }],
    constants: [{ row: 5, col: 10, text: 'Touche', style: { color: 'TRQ', attrs: ['RI'] } }, { row: 7, col: 10, text: 'Fort', style: { attrs: ['HI'] } }] };
  await post(page, { type: 'input', screen: win });
  const color = (selector, property = 'color') => page.locator(selector).first().evaluate((node, p) => getComputedStyle(node)[p], property);
  expect(await color('.cell:has-text("Select one")')).toBe('rgb(120, 144, 240)');           // BLU
  expect(await color('.cell.frozen:has-text("Select one")', 'opacity')).toBe('1');          // l'écran dessous n'est plus atténué
  expect(await color('.window', 'borderTopColor')).toBe('rgb(240, 24, 24)');                // cadre RED
  expect(await color('.cell:has-text("Touche")', 'backgroundColor')).toBe('rgb(84, 228, 228)');   // RI : fond = couleur TRQ
  expect(await color('.cell:has-text("Touche")')).toBe('rgb(0, 0, 0)');
  expect(await color('.cell:has-text("Fort")')).toBe('rgb(255, 255, 255)');                 // HI sans couleur : blanc
  expect(await color('[data-id="CONF"]')).toBe('rgb(240, 216, 36)');                        // YLW
  expect(await color('[data-id="CONF"]', 'borderBottomColor')).toBe('rgb(240, 216, 36)');   // UL
  await page.screenshot({ path: path.join(__dirname, '..', 'test-results', 'attributs.png') });
});
