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

// Lance vitest depuis la racine du projet (parent de JSTEST) ; sous Windows, npx est npx.cmd
export function buildTestCommand(
  testFile: string,
  env: NodeJS.ProcessEnv = process.env,
  platform: string = process.platform,
): TestCommand {
  return {
    cmd: platform === 'win32' ? 'npx.cmd' : 'npx',
    args: ['vitest', 'run', testFile],
    cwd: path.dirname(path.dirname(testFile)),
    env,
  };
}
