// Recette locale : importe chaque *.dspf d'un dossier avec le tables.json voisin.
// Usage : node scripts/check-dds.js [dossier]   (défaut : local/dds ; compiler avant : npm run compile)
// N'affiche jamais le source ; les messages d'erreur de l'import peuvent toutefois citer des noms de zones ou des arguments de mots-clés du fichier : relire la sortie avant de la coller ailleurs.
const fs = require('fs');
const os = require('os');
const path = require('path');

const OUT = path.join(__dirname, '..', 'out');
if (!fs.existsSync(path.join(OUT, 'dds', 'convert.js'))) {
  console.log("out/ absent ou incomplet : lancez d'abord npm run compile");
  process.exit(1);
}
const { loadContextFromFolder } = require(path.join(OUT, 'context'));
const { importDds } = require(path.join(OUT, 'dds', 'convert'));
const { screenTypeOfColumn } = require(path.join(OUT, 'dds', 'load'));

const folder = path.resolve(process.argv[2] ?? path.join(__dirname, '..', 'local', 'dds'));
const names = fs.existsSync(folder) ? fs.readdirSync(folder).filter(n => /\.dspf$/i.test(n)).sort() : [];
if (names.length === 0) {
  console.log(`rien à importer dans ${folder}`);
  process.exit(0);
}

// Tables du tables.json voisin, normalisées comme le fait le chargeur de contexte
let tables = {};
const tablesFile = path.join(folder, 'tables.json');
if (fs.existsSync(tablesFile)) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'check-dds-'));
  try {
    fs.copyFileSync(tablesFile, path.join(tmp, 'tables.json'));
    tables = loadContextFromFolder(tmp).tables;
  } catch (err) {
    console.log(`${tablesFile} : ${err.message}`);
    process.exit(1);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}
const resolve = (file, field) => {
  if (file === undefined) return undefined;
  const column = tables[file.toUpperCase()]?.columns.find(c => c.name.toUpperCase() === field.toUpperCase());
  return column === undefined ? undefined : screenTypeOfColumn(column.type);
};

let failed = 0;
for (const name of names) {
  const filePath = path.join(folder, name);
  const fileName = name.slice(0, -'.dspf'.length).toUpperCase();
  try {
    const imported = importDds(fs.readFileSync(filePath, 'utf8'), fileName, resolve, filePath);
    const count = Object.keys(imported[fileName].formats).length;
    console.log(`${name} : importé (${count} formats)`);
  } catch (err) {
    failed++;
    console.log(err.message.includes(filePath) ? err.message : `${filePath} : ${err.message}`);
  }
}
if (failed > 0) console.log('Attention : les messages ci-dessus peuvent citer des noms de zones ou des arguments de mots-clés du fichier ; relire la sortie avant de la coller ailleurs.');
process.exit(failed > 0 ? 1 : 0);
