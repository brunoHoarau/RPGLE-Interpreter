// Côté hôte : lance le worker d'exécution et relaie ses messages ; sans dépendance à VS Code (testable sous Node)
import * as path from 'path';
import { Worker } from 'worker_threads';
import type { Screen, ScreenInput } from '../screens/protocol';
import { createReplyBuffer, postClosed, postReply } from './channel';
import type { SessionStart, WorkerMessage } from './messages';

export interface SessionHandlers {
  onOutput(line: string): void;
  onScreen(message: { kind: 'show' | 'input'; screen: Screen }): void;
  onDone(): void;
  onError(message: string): void;
  onStopped(): void;
}

export interface Session {
  answer(input: ScreenInput): void;   // réponse du panneau à un écran 'input'
  close(): void;                      // panneau fermé pendant l'attente : le programme s'arrête en erreur
  stop(): void;                       // arrêt immédiat (terminate), sans erreur
  exited(): Promise<void>;            // le worker a fini
}

export function startSession(start: Omit<SessionStart, 'replyBuffer'>, handlers: SessionHandlers, bufferSize?: number): Session {
  const replyBuffer = createReplyBuffer(bufferSize);
  const worker = new Worker(path.join(__dirname, 'worker.js'), { workerData: { ...start, replyBuffer } });
  let ended = false;   // fin déjà signalée (done, error ou stopped) : plus aucun message n'est relayé
  const end = (signal: () => void): void => {
    if (ended) return;
    ended = true;
    signal();
  };
  const exited = new Promise<void>(resolve => worker.on('exit', () => resolve()));

  worker.on('message', (message: WorkerMessage) => {
    if (ended) return;
    if (message.type === 'output') handlers.onOutput(message.line);
    else if (message.type === 'screen') handlers.onScreen({ kind: message.kind, screen: message.screen });
    else if (message.type === 'done') end(handlers.onDone);
    else end(() => handlers.onError(message.message));
  });
  worker.on('error', error => end(() => handlers.onError(error.message)));
  worker.on('exit', () => end(() => handlers.onError("l'exécution s'est arrêtée sans résultat")));

  return {
    answer(input) {
      try {
        postReply(replyBuffer, input);
      } catch (error: any) {
        end(() => handlers.onError(error.message));
        void worker.terminate();
      }
    },
    close: () => postClosed(replyBuffer),
    stop() {
      end(handlers.onStopped);
      void worker.terminate();
    },
    exited: () => exited,
  };
}
