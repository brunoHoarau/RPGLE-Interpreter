const fs = require('fs');

// Un EXFMT enregistre le même écran deux fois de suite (show puis input) : règle de rejeu =
// deux entrées consécutives strictement égales (fichier, format, champs, valeurs, message…) comptent pour une.
function dedupeScreens(screens) {
  const out = [];
  let last;
  for (const screen of screens) {
    const key = JSON.stringify(screen);
    if (key !== last) out.push(screen);
    last = key;
  }
  return out;
}

// Mode « voir » : si RPGLE_TRACE_FILE est défini, ajoute une ligne JSON { program, screens } par call
function writeTrace(program, screens) {
  const file = process.env.RPGLE_TRACE_FILE;
  if (!file) return;
  fs.appendFileSync(file, JSON.stringify({ program, screens: dedupeScreens(screens) }) + '\n');
}

module.exports = { dedupeScreens, writeTrace };
