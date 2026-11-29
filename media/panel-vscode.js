// Pont VS Code de la page du panneau : seul fichier qui connaît acquireVsCodeApi
const vscode = acquireVsCodeApi();
const ui = PanelUi.mount(document.getElementById('root'), message => vscode.postMessage(message));
window.addEventListener('message', event => ui.onMessage(event.data));
vscode.postMessage({ type: 'ready' });   // l'hôte n'envoie rien avant
