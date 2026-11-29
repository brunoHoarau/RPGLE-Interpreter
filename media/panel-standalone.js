// Page autonome (navigateur, tests Playwright) : le pont `send` range les messages dans window.__sent,
// les messages entrants arrivent par window.postMessage.
window.__sent = [];
const ui = PanelUi.mount(document.getElementById('root'), message => window.__sent.push(message));
window.addEventListener('message', event => ui.onMessage(event.data));
