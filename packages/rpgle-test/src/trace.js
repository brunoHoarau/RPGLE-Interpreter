const fs = require('fs');

// Mode « voir » : si RPGLE_TRACE_FILE est défini, ajoute une ligne JSON { program, screens } par call
// (screens = écrans de rejeu, un par EXFMT). Une trace perdue ne doit jamais masquer l'erreur du test.
function writeTrace(program, screens) {
  const file = process.env.RPGLE_TRACE_FILE;
  if (!file) return;
  try {
    fs.appendFileSync(file, JSON.stringify({ program, screens }) + '\n');
  } catch (e) {
    process.stderr.write(`rpgle-test : trace non écrite (${e.message})\n`);
  }
}

module.exports = { writeTrace };
