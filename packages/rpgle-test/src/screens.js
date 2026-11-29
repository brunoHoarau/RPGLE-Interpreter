const path = require('path');

const OUT = path.join(__dirname, '../../../out');
const { ScreenSimulator } = require(path.join(OUT, 'screens', 'simulator'));
const { ScriptedTerminal } = require(path.join(OUT, 'screens', 'scripted-terminal'));
const { normalizeDisplays } = require(path.join(OUT, 'screens', 'definition'));

// Ajoute à l'ExecutionContext les définitions d'écrans de options.displays (format displays.json)
function addDisplays(context, options) {
  if (!options.displays) return;
  context.displays = {
    ...(context.displays ?? {}),
    ...normalizeDisplays(structuredClone(options.displays), 'displays'),
  };
}

// Terminal scripté partagé par tous les fichiers écran ; enregistre chaque écran vu (show ou input)
function createScreens(script) {
  const scripted = new ScriptedTerminal(script);
  const shown = [];
  const terminal = {
    show(screen) { shown.push(screen); scripted.show(screen); },
    // EXFMT = show (WRITE) puis input (READ) : deux entrées, dans l'ordre
    input(screen) { shown.push(screen); return scripted.input(screen); },
  };
  const factory = (file, definition) => new ScreenSimulator(file, definition, terminal);
  return { factory, shown, remaining: () => scripted.remaining };
}

module.exports = { addDisplays, createScreens };
