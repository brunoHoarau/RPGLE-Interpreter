// Panneau 5250 de VS Code : un webview qui affiche la page de media/ et relaie ses messages (seul fichier avec extension.ts à connaître `vscode`)
import * as vscode from 'vscode';
import type { Screen, ScreenInput } from '../screens/protocol';

export interface PanelEvents {
  onInput(input: ScreenInput): void;   // saisie validée par l'opérateur
  onStop(): void;                      // bouton « Arrêter »
  onClosed(): void;                    // panneau fermé
}

type ToPage = { type: 'show' | 'input'; screen: Screen } | { type: 'status'; kind: 'running' | 'done' | 'error'; text: string };

export class PanelHost {
  private panel?: vscode.WebviewPanel;
  private ready = false;
  private queue: ToPage[] = [];

  constructor(private readonly extensionUri: vscode.Uri, private events: PanelEvents) {}

  bind(events: PanelEvents): void {
    this.events = events;
  }

  send(message: ToPage): void {
    this.open();
    if (this.ready) void this.panel!.webview.postMessage(message);
    else this.queue.push(message);
  }

  dispose(): void {
    this.panel?.dispose();
  }

  private open(): void {
    if (this.panel) return;
    const media = vscode.Uri.joinPath(this.extensionUri, 'media');
    const panel = vscode.window.createWebviewPanel('rpgle.screen', 'RPGLE : écran 5250', { viewColumn: vscode.ViewColumn.Beside, preserveFocus: false },
      { enableScripts: true, localResourceRoots: [media], retainContextWhenHidden: true });
    this.panel = panel;
    this.ready = false;
    panel.webview.html = this.html(panel.webview, media);
    panel.webview.onDidReceiveMessage(message => {
      if (message.type === 'ready') {
        this.ready = true;
        for (const queued of this.queue.splice(0)) void panel.webview.postMessage(queued);
      } else if (message.type === 'input') this.events.onInput(message.input);
      else if (message.type === 'stop') this.events.onStop();
    });
    panel.onDidDispose(() => {
      this.panel = undefined;
      this.queue = [];
      this.events.onClosed();
    });
  }

  // CSP stricte : uniquement les fichiers de media/, aucun script ni style en ligne
  private html(webview: vscode.Webview, media: vscode.Uri): string {
    const uri = (file: string) => webview.asWebviewUri(vscode.Uri.joinPath(media, file));
    return `<!doctype html>
<html lang="fr"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource}; script-src ${webview.cspSource};">
<link rel="stylesheet" href="${uri('panel.css')}"></head>
<body><div id="root"></div>
<script src="${uri('panel-core.js')}"></script>
<script src="${uri('panel-ui.js')}"></script>
<script src="${uri('panel-vscode.js')}"></script>
</body></html>`;
  }
}
