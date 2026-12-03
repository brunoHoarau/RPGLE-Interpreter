// Panneau 5250 : cœur de la page, sans DOM (modèle de grille, navigation Tab, touches, saisies).
// Chargé tel quel par le webview (window.PanelCore) et par les tests Node (require).
(function () {
  const COLS = 80;

  // Écran reçu du simulateur -> cellules de texte fixes + zones de saisie triées (ligne, colonne)
  function buildModel(screen) {
    // Fenêtre : coordonnées relatives à la zone intérieure (origine = window.row/col) -> positions absolues
    const w = screen.window;
    const dr = w ? w.row - 1 : 0;
    const dc = w ? w.col - 1 : 0;
    const withStyle = (cell, source) => (source.style ? { ...cell, style: source.style } : cell);   // style : { color, attrs } ou absent
    const cells = screen.constants.map(c => withStyle({ row: c.row + dr, col: c.col + dc, text: c.text }, c));
    const inputs = [];
    const place = (field, rrn) => {
      if (field.usage === 'O') {
        cells.push(withStyle({ row: field.row + dr, col: field.col + dc, text: field.value }, field));
        return;
      }
      const input = { id: rrn === undefined ? field.name : `${rrn}:${field.name}`, name: field.name };
      if (rrn !== undefined) input.rrn = rrn;
      inputs.push(withStyle({ ...input, row: field.row + dr, col: field.col + dc, length: field.length, numeric: field.numeric, value: field.value }, field));
    };
    for (const field of screen.fields) place(field);
    let lastRow = 0;
    for (const row of screen.subfile ? screen.subfile.rows : []) {
      for (const field of row.fields) {
        place(field, row.rrn);
        lastRow = Math.max(lastRow, field.row + dr);
      }
    }
    const end = screen.subfile && screen.subfile.end;
    if (end && lastRow > 0) cells.push({ row: lastRow + 1, col: (w ? w.width : COLS) - end.length + dc, text: end });
    inputs.sort((a, b) => a.row - b.row || a.col - b.col);
    const model = { cells, inputs, message: screen.message !== undefined ? screen.message : (screen.errors ? screen.errors[0] : undefined), formats: screen.formats };
    if (w) {
      // Cadre autour de la zone intérieure ; l'écran dessous reste affiché, figé (ses zones ne sont pas saisissables)
      model.box = { row: w.row, col: w.col, height: w.height, width: w.width, title: w.title, ...(w.border ? { border: w.border } : {}) };
      if (screen.underlying) model.under = buildModel(screen.underlying);
    }
    return model;
  }

  // Tab / Maj+Tab : zone suivante ou précédente, cyclique ; id inconnu -> première (ou dernière) zone
  function nextInput(model, id, backwards) {
    const n = model.inputs.length;
    if (n === 0) return undefined;
    const at = model.inputs.findIndex(i => i.id === id);
    if (at < 0) return model.inputs[backwards ? n - 1 : 0].id;
    return model.inputs[(at + (backwards ? n - 1 : 1)) % n].id;
  }

  // Touche du navigateur -> touche 5250 ; undefined si elle n'en est pas une
  function keyFor({ key, shiftKey }) {
    if (key === 'Enter') return 'ENTER';
    if (key === 'PageUp') return 'PAGEUP';
    if (key === 'PageDown') return 'PAGEDOWN';
    const m = /^F(\d+)$/.exec(key);
    if (m && Number(m[1]) >= 1 && Number(m[1]) <= 12) return `F${Number(m[1]) + (shiftKey ? 12 : 0)}`;
    return undefined;
  }

  // Zone numérique : chiffres, un signe en tête, un seul séparateur décimal (, ou .)
  function filterNumeric(text) {
    let out = '';
    let separator = false;
    for (const ch of text) {
      if (/\d/.test(ch)) out += ch;
      else if ((ch === '-' || ch === '+') && out === '') out += ch;
      else if ((ch === ',' || ch === '.') && !separator) {
        separator = true;
        out += ch;
      }
    }
    return out;
  }

  // Position du curseur (ligne, colonne 1-based) dans la zone `id` à `offset` caractères de son début ;
  // un décalage après le dernier caractère reste sur la dernière colonne de la zone. undefined si aucune zone focalisée.
  function cursorFor(model, id, offset) {
    const input = model.inputs.find(i => i.id === id);
    if (!input) return undefined;
    return { row: input.row, col: input.col + Math.max(0, Math.min(offset, input.length - 1)) };
  }

  // typed : Map id -> texte des zones touchées. fields : zones du contrôle ; lines : lignes touchées, par rang croissant
  function collectInput(model, typed, key, cursor) {
    const fields = {};
    const rows = new Map();
    for (const input of model.inputs) {
      if (!typed.has(input.id)) continue;
      if (input.rrn === undefined) fields[input.name] = typed.get(input.id);
      else rows.set(input.rrn, { ...(rows.get(input.rrn) || {}), [input.name]: typed.get(input.id) });
    }
    const input = { key, fields };
    if (cursor) input.cursor = cursor;
    if (rows.size > 0) input.lines = [...rows.keys()].sort((a, b) => a - b).map(rrn => ({ rrn, fields: rows.get(rrn) }));
    return input;
  }

  const api = { buildModel, nextInput, keyFor, filterNumeric, cursorFor, collectInput };
  if (typeof module !== 'undefined') module.exports = api;
  else window.PanelCore = api;
})();
