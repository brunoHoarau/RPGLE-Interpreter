// Terminal du worker : poste les écrans à l'hôte, puis attend la réponse du panneau (tampon partagé)
import type { Screen, ScreenInput, Terminal } from '../screens/protocol';
import { waitReply } from './channel';
import type { WorkerMessage } from './messages';

export class PanelTerminal implements Terminal {
  constructor(private readonly replyBuffer: SharedArrayBuffer, private readonly post: (message: WorkerMessage) => void) {}

  // Le panneau ne sait pas encore dessiner une fenêtre : échec explicite plutôt qu'un écran sans bordure
  private refuseWindow(screen: Screen): void {
    if (screen.window) throw new Error(`fenêtre 5250 : rendu dans le panneau non encore pris en charge (format ${screen.format})`);
  }

  show(screen: Screen): void {
    this.refuseWindow(screen);
    this.post({ type: 'screen', kind: 'show', screen });
  }

  input(screen: Screen): ScreenInput {
    this.refuseWindow(screen);
    this.post({ type: 'screen', kind: 'input', screen });
    const reply = waitReply(this.replyBuffer);
    if (reply.kind === 'closed') throw new Error("écran fermé par l'utilisateur");
    return reply.input;
  }
}
