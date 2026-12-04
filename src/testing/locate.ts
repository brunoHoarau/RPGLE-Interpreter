import * as fs from 'fs';
import * as path from 'path';

// …/QRPGLE/x.rpgle -> …/JSTEST/x.test.js (JSTEST est frère de QRPGLE ; la casse de QRPGLE est libre)
export function findTestFile(rpgPath: string): string {
  const dossier = path.dirname(rpgPath);
  if (path.basename(dossier).toUpperCase() !== 'QRPGLE') {
    throw new Error(`Le fichier doit se trouver dans un dossier QRPGLE : ${rpgPath}`);
  }
  const nom = path.basename(rpgPath, path.extname(rpgPath));
  const testFile = path.join(path.dirname(dossier), 'JSTEST', `${nom}.test.js`);
  if (!fs.existsSync(testFile)) {
    throw new Error(`Fichier de test introuvable : ${testFile}`);
  }
  return testFile;
}

export interface TestCommand {
  cmd: string;
  args: string[];
  cwd: string;
  env: NodeJS.ProcessEnv;
}

// Cherche node_modules/vitest en remontant depuis la racine du projet et renvoie son binaire
function resolveVitestBin(racine: string): string {
  for (let dir = racine; ; dir = path.dirname(dir)) {
    const pkgFile = path.join(dir, 'node_modules', 'vitest', 'package.json');
    if (fs.existsSync(pkgFile)) {
      const bin = JSON.parse(fs.readFileSync(pkgFile, 'utf8')).bin;
      const rel = typeof bin === 'string' ? bin : bin?.vitest;
      if (rel) return path.join(path.dirname(pkgFile), rel);
      break;
    }
    if (path.dirname(dir) === dir) break;
  }
  throw new Error("vitest n'est pas installé dans le projet : lancez npm install vitest (et installez rpgle-test en lien local : voir packages/rpgle-test/README.md)");
}

// Lance vitest via node (sans shell) depuis la racine du projet (parent de JSTEST)
export function buildTestCommand(testFile: string, env: NodeJS.ProcessEnv = process.env): TestCommand {
  // VS Code donne un chemin à lettre de lecteur minuscule : Vitest chargerait deux copies de lui-même (une par casse)
  testFile = fs.realpathSync.native(testFile);
  const cwd = path.dirname(path.dirname(testFile));
  const sansCouleur: NodeJS.ProcessEnv = { ...env, NO_COLOR: '1' };
  delete sansCouleur.FORCE_COLOR;
  return { cmd: process.execPath, args: [resolveVitestBin(cwd), 'run', testFile], cwd, env: sansCouleur };
}
