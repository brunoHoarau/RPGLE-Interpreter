// Messages entre l'hôte (extension) et le worker qui exécute le programme
import type { Screen } from '../screens/protocol';

// Transmis au worker (workerData) : le worker charge lui-même le contexte, les fonctions ne traversent pas postMessage
export interface SessionStart {
  source: string;
  documentPath?: string;       // absent : document non enregistré (pas de /COPY ni de programmes appelés)
  contextPath: string;
  rpgppopt: string;
  replyBuffer: SharedArrayBuffer;
}

export type WorkerMessage =
  | { type: 'output'; line: string }
  | { type: 'screen'; kind: 'show' | 'input'; screen: Screen }   // show : sans attente ; input : le worker attend la réponse
  | { type: 'done' }
  | { type: 'error'; message: string };
