import * as fs from 'fs';
import * as path from 'path';

// Emplacements du test de x.rpgle, par ordre de préférence :
//   ../JSTEST/x.test.js (cas QRPGLE/x.rpgle), JSTEST/x.test.js, x.test.js (à côté du source)
// Le source peut se trouver dans n'importe quel dossier.
export function findTestFile(rpgPath: string): string {
  const dossier = path.dirname(rpgPath);
  const nom = path.basename(rpgPath, path.extname(rpgPath));
  const candidats = [
    path.join(path.dirname(dossier), 'JSTEST', `${nom}.test.js`),
    path.join(dossier, 'JSTEST', `${nom}.test.js`),
    path.join(dossier, `${nom}.test.js`),
  ];
  const trouve = candidats.find(c => fs.existsSync(c));
  if (!trouve) {
    throw new Error(`Fichier de test introuvable, emplacements cherchés :\n${candidats.join('\n')}`);
  }
  return trouve;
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

// Lance vitest via node (sans shell) depuis la racine du projet (parent de JSTEST, sinon dossier du test)
export function buildTestCommand(testFile: string, env: NodeJS.ProcessEnv = process.env): TestCommand {
  // VS Code donne un chemin à lettre de lecteur minuscule : Vitest chargerait deux copies de lui-même (une par casse)
  testFile = fs.realpathSync.native(testFile);
  // JSTEST : racine du projet = son parent ; test à côté du source : son propre dossier
  const dossierTest = path.dirname(testFile);
  const cwd = path.basename(dossierTest).toUpperCase() === 'JSTEST' ? path.dirname(dossierTest) : dossierTest;
  const sansCouleur: NodeJS.ProcessEnv = { ...env, NO_COLOR: '1' };
  delete sansCouleur.FORCE_COLOR;
  return { cmd: process.execPath, args: [resolveVitestBin(cwd), 'run', testFile], cwd, env: sansCouleur };
}
