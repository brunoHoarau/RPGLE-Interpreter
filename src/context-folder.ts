import * as fs from 'fs';
import * as path from 'path';

// Dossier context/ le plus proche : on remonte depuis le dossier du fichier jusqu'à la racine du disque.
// Sans résultat : context/ sous le dossier de travail s'il est connu, sinon à côté du dossier parent du fichier
// (le dossier n'existe pas alors ; le message de contexte vide l'indique).
export function findContextFolder(filePath: string, workspaceFolder?: string): string {
  let dir = path.dirname(filePath);
  for (;;) {
    const candidate = path.join(dir, 'context');
    if (fs.existsSync(candidate) && fs.statSync(candidate).isDirectory()) return candidate;
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return workspaceFolder
    ? path.join(workspaceFolder, 'context')
    : path.join(path.dirname(path.dirname(filePath)), 'context');
}
