// Découverte des fichiers écran DDS (*.dspf) d'un dossier de contexte
import type { TableDefinition } from '../context';
import type { DisplayFileDefinition } from '../screens/definition';
import { importDds } from './convert';

// Colonne SQL -> type du modèle d'écran. Entiers : longueur du plus grand entier signé
// (SMALLINT 5, INTEGER 10, BIGINT 19 chiffres). Tout autre type est refusé, jamais approximé.
export function screenTypeOfColumn(sqlType: string): string {
  const t = sqlType.trim().toUpperCase().replace(/\s+/g, ' ');
  let m = /^(?:CHAR|CHARACTER|VARCHAR)\s*\(\s*(\d+)\s*\)$/.exec(t);
  if (m) return `char(${m[1]})`;
  m = /^(?:DECIMAL|DEC|NUMERIC)\s*\(\s*(\d+)\s*(?:,\s*(\d+)\s*)?\)$/.exec(t);
  if (m) return `zoned(${m[1]}:${m[2] ?? 0})`;
  if (t === 'SMALLINT') return 'zoned(5:0)';
  if (t === 'INT' || t === 'INTEGER') return 'zoned(10:0)';
  if (t === 'BIGINT') return 'zoned(19:0)';
  throw new Error(`type de colonne ${sqlType} non supporté pour une zone écran (REFFLD)`);
}

// Résout une zone de référence dans les tables du contexte (nom de fichier et de zone sans casse)
function resolverOf(tables: { [name: string]: TableDefinition }) {
  return (file: string | undefined, field: string): string | undefined => {
    if (file === undefined) return undefined;
    const table = tables[file.toUpperCase()];
    const column = table?.columns.find(c => c.name.toUpperCase() === field.toUpperCase());
    return column === undefined ? undefined : screenTypeOfColumn(column.type);
  };
}

// Importe tous les *.dspf du dossier (ordre alphabétique) ; displays.json (existingDisplays) l'emporte
export function loadDdsFiles(folder: string, tables: { [name: string]: TableDefinition },
                             existingDisplays: { [file: string]: DisplayFileDefinition }):
    { displays: { [file: string]: DisplayFileDefinition }; warnings: string[] } {
  const fs = require('fs');
  const path = require('path');
  const displays: { [file: string]: DisplayFileDefinition } = {};
  const warnings: string[] = [];
  if (!fs.existsSync(folder)) return { displays, warnings };
  const names: string[] = fs.readdirSync(folder).filter((n: string) => /\.dspf$/i.test(n)).sort();
  const resolve = resolverOf(tables);
  for (const name of names) {
    const filePath = path.join(folder, name);
    const fileName = name.slice(0, -'.dspf'.length).toUpperCase();
    let imported: { [file: string]: DisplayFileDefinition };
    try {
      imported = importDds(fs.readFileSync(filePath, 'utf8'), fileName, resolve, filePath);
    } catch (err: any) {
      throw new Error(err.message.includes(filePath) ? err.message : `${filePath} : ${err.message}`);
    }
    if (fileName in existingDisplays) {
      warnings.push(`fichier écran ${fileName} défini dans displays.json et ${name} : displays.json retenu`);
    } else {
      Object.assign(displays, imported);
    }
  }
  return { displays, warnings };
}
