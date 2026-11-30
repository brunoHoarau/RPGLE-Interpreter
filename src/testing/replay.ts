// Partie vscode du mode « voir » : rejoue dans le panneau 5250 les écrans relevés pendant les tests
import * as vscode from 'vscode';
import { PanelHost } from '../interactive/panel-host';
import { TraceEntry } from './trace-read';

export async function replayTrace(extensionUri: vscode.Uri, entries: TraceEntry[]): Promise<void> {
  const total = entries.reduce((n, e) => n + e.screens.length, 0);
  if (total === 0) {
    vscode.window.showInformationMessage('Aucun écran affiché pendant ce test');
    return;
  }
  let closed = false;
  let release = () => {};
  const closing = new Promise<undefined>(resolve => { release = () => resolve(undefined); });
  const close = () => { closed = true; release(); };   // fermer le panneau libère toujours le rejeu
  const panel = new PanelHost(extensionUri, { onInput() {}, onStop: close, onClosed: close });
  try {
    for (const entry of entries) {
      for (let i = 0; i < entry.screens.length; i++) {
        if (entry.screens[i].window) {   // rendu des fenêtres : incrément suivant
          vscode.window.showInformationMessage('Écran fenêtre non rendu (rendu des fenêtres : incrément suivant)');
          continue;
        }
        panel.send({ type: 'show', screen: entry.screens[i] });
        const choice = await Promise.race([
          vscode.window.showInformationMessage(`${entry.program} — écran ${i + 1}/${entry.screens.length}`, 'Suivant', 'Arrêter'),
          closing,
        ]);
        if (choice !== 'Suivant' || closed) return;   // « Arrêter », message fermé ou panneau fermé
      }
    }
  } finally {
    panel.dispose();
  }
}
