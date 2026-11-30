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
  // Écrans de rejeu : un par écran distinct. Un EXFMT = show puis input du même écran, immédiatement
  // à la suite : le show en attente est absorbé par l'input qui suit (repéré à l'enregistrement, pas par égalité de contenu).
  const replay = [];
  let pendingShow;
  const terminal = {
    show(screen) { shown.push(screen); replay.push(screen); pendingShow = screen; scripted.show(screen); },
    // EXFMT = show (WRITE) puis input (READ) : deux entrées dans shown, une seule dans replay
    input(screen) {
      shown.push(screen);
      if (pendingShow === undefined || JSON.stringify(pendingShow) !== JSON.stringify(screen)) replay.push(screen);
      pendingShow = undefined;
      return scripted.input(screen);
    },
  };
  const factory = (file, definition, clock) => new ScreenSimulator(file, definition, terminal, clock);
  return { factory, shown, replay, record: terminal, remaining: () => scripted.remaining };
}

module.exports = { addDisplays, createScreens };
