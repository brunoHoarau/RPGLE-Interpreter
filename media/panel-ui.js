// Panneau 5250 : couche DOM. Dépend de PanelCore ; aucun appel à VS Code (le pont `send` est fourni par l'hôte de la page).
// Messages entrants : { type: 'show' | 'input', screen } et { type: 'status', kind: 'running' | 'done' | 'error', text }.
// Messages sortants (send) : { type: 'input', input: ScreenInput } et { type: 'stop' }.
(function () {
  const core = typeof module !== 'undefined' ? require('./panel-core.js') : window.PanelCore;

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;   // jamais innerHTML : le texte des écrans reste littéral
    return node;
  }

  // Style 5250 : une classe de couleur (c-BLU…) et une classe par attribut (a-RI…), rendues par panel.css
  function styled(node, style) {
    if (style && style.color) node.classList.add(`c-${style.color}`);
    for (const attribute of (style && style.attrs) || []) node.classList.add(`a-${attribute}`);
    return node;
  }

  function mount(root, send) {
    root.textContent = '';
    const screenBox = el('div', 'screen');
    const status = el('div', 'status');
    const toolbar = el('div', 'toolbar');
    root.append(screenBox, status, toolbar);

    let model = { inputs: [], cells: [] };
    let typed = new Map();
    let lastFocus;           // { id, offset } : dernière zone focalisée et position du curseur dans la zone
    let waiting = false;     // un écran 'input' attend la réponse de l'opérateur

    const position = (node, row, col) => {
      node.style.top = `calc(${row - 1} * var(--lh))`;
      node.style.left = `${col - 1}ch`;
    };

    function submit(key) {
      if (!waiting) return;
      waiting = false;
      // Curseur (INFDS POS(370)) : dernière position connue dans une zone, même si un bouton de touche a pris le focus
      const cursor = lastFocus ? core.cursorFor(model, lastFocus.id, lastFocus.offset) : undefined;
      screenBox.querySelectorAll('input').forEach(i => { i.disabled = true; });
      send({ type: 'input', input: core.collectInput(model, typed, key, cursor) });
    }

    function drawLayer(layer, frozen) {
      if (layer.box) {
        const b = layer.box;
        const frame = styled(el('div', frozen ? 'window frozen' : 'window'), b.border);
        frame.style.top = `calc(${b.row - 2} * var(--lh))`;
        frame.style.left = `${b.col - 2}ch`;
        frame.style.width = `${b.width + 2}ch`;
        frame.style.height = `calc(${b.height + 2} * var(--lh))`;
        screenBox.append(frame);
        if (b.title) {
          const title = el('span', 'cell window-title', ` ${b.title} `);
          position(title, b.row - 1, b.col + Math.max(0, Math.floor((b.width - b.title.length - 2) / 2)));
          screenBox.append(title);
        }
      }
      for (const cell of layer.cells) {
        const span = styled(el('span', frozen ? 'cell frozen' : 'cell', cell.text), cell.style);
        position(span, cell.row, cell.col);
        screenBox.append(span);
      }
      if (frozen) {
        for (const field of layer.inputs) {
          const span = styled(el('span', 'cell frozen', field.value), field.style);
          position(span, field.row, field.col);
          screenBox.append(span);
        }
      }
    }

    function render(screen, interactive) {
      model = core.buildModel(screen);
      typed = new Map();
      lastFocus = undefined;
      waiting = interactive;
      screenBox.textContent = '';
      screenBox.classList.remove('dimmed');
      // Écrans dessous (fenêtre), du plus ancien au plus récent : figés et atténués
      const layers = [];
      for (let m = model.under; m; m = m.under) layers.unshift(m);
      for (const layer of layers) drawLayer(layer, true);
      drawLayer(model, false);
      for (const field of model.inputs) {
        const input = styled(el('input', 'field'), field.style);
        input.value = String(field.value).replace(/ +$/, "");
        input.maxLength = field.length;
        input.disabled = !interactive;
        input.dataset.id = field.id;
        input.spellcheck = false;
        input.autocomplete = 'off';
        input.style.width = `${field.length}ch`;
        position(input, field.row, field.col);
        input.addEventListener('input', () => {
          if (field.numeric) input.value = core.filterNumeric(input.value);
          typed.set(field.id, input.value);
        });
        const remember = () => { lastFocus = { id: field.id, offset: input.selectionStart || 0 }; };
        for (const name of ['focus', 'click', 'keyup', 'input']) input.addEventListener(name, remember);
        screenBox.append(input);
      }
      if (model.message) {
        const line = el('span', 'cell message', model.message);
        position(line, 24, 1);
        screenBox.append(line);
      }
      if (interactive) {
        const first = screenBox.querySelector('input.a-PC') || screenBox.querySelector('input');   // PC : curseur positionné sur cette zone
        if (first) first.focus();
      }
    }

    function focusNext(from, backwards) {
      const id = core.nextInput(model, from, backwards);
      const target = [...screenBox.querySelectorAll('input')].find(i => i.dataset.id === id);
      if (target) target.focus();
    }

    document.addEventListener('keydown', event => {
      if (event.key === 'Tab') {
        event.preventDefault();
        if (waiting) focusNext(document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.id : undefined, event.shiftKey);
        return;
      }
      const key = core.keyFor(event);
      if (key === undefined) return;
      event.preventDefault();
      submit(key);
    });

    const button = (label, action) => {
      const b = el('button', 'key', label);
      b.type = 'button';
      b.addEventListener('click', action);
      toolbar.append(b);
    };
    button('Entrée', () => submit('ENTER'));
    for (let n = 1; n <= 24; n++) button(`F${n}`, () => submit(`F${n}`));
    button('PgUp', () => submit('PAGEUP'));
    button('PgDn', () => submit('PAGEDOWN'));
    const stop = el('button', 'key stop', 'Arrêter');
    stop.type = 'button';
    stop.addEventListener('click', () => send({ type: 'stop' }));
    toolbar.append(stop);

    return {
      onMessage(message) {
        if (message.type === 'show') render(message.screen, false);
        else if (message.type === 'input') render(message.screen, true);
        else if (message.type === 'status') {
          status.textContent = message.text;
          status.className = `status ${message.kind}`;
          if (message.kind !== 'running') {
            waiting = false;
            screenBox.classList.add('dimmed');
            screenBox.querySelectorAll('input').forEach(i => { i.disabled = true; });
          }
        }
      },
    };
  }

  const api = { mount };
  if (typeof module !== 'undefined') module.exports = api;
  else window.PanelUi = api;
})();
