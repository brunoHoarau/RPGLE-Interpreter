// Test de fumée de la page du panneau (hors `npm run check`) : npm run test:panneau
const { defineConfig } = require('@playwright/test');
module.exports = defineConfig({ testDir: 'e2e', timeout: 20000, reporter: 'line', use: { headless: true } });
