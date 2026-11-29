// Canal de réponse hôte -> worker : un tampon partagé où l'hôte dépose la saisie du panneau et réveille le worker bloqué.
// Disposition : [état int32][longueur int32][données UTF-8 (JSON)]
import type { ScreenInput } from '../screens/protocol';

const HEADER = 8;
const EMPTY = 0;
const INPUT = 1;
const CLOSED = 2;

export type Reply = { kind: 'input'; input: ScreenInput } | { kind: 'closed' };

// size : capacité des données en octets
export function createReplyBuffer(size = 262144): SharedArrayBuffer {
  return new SharedArrayBuffer(HEADER + size);
}

export function postReply(buf: SharedArrayBuffer, input: ScreenInput): void {
  const bytes = new TextEncoder().encode(JSON.stringify(input));
  const capacity = buf.byteLength - HEADER;
  if (bytes.length > capacity) {
    throw new Error(`réponse du panneau trop grande (${bytes.length} octets, tampon de ${capacity} octets)`);
  }
  new Uint8Array(buf, HEADER).set(bytes);
  const state = new Int32Array(buf, 0, 2);
  Atomics.store(state, 1, bytes.length);
  signal(state, INPUT);
}

export function postClosed(buf: SharedArrayBuffer): void {
  signal(new Int32Array(buf, 0, 2), CLOSED);
}

// Bloque jusqu'à une réponse, puis remet l'état à zéro
export function waitReply(buf: SharedArrayBuffer): Reply {
  const state = new Int32Array(buf, 0, 2);
  while (Atomics.load(state, 0) === EMPTY) Atomics.wait(state, 0, EMPTY);
  const kind = Atomics.load(state, 0);
  let reply: Reply = { kind: 'closed' };
  if (kind === INPUT) {
    const bytes = new Uint8Array(Atomics.load(state, 1));
    bytes.set(new Uint8Array(buf, HEADER, bytes.length));   // copie hors du tampon partagé pour TextDecoder
    reply = { kind: 'input', input: JSON.parse(new TextDecoder().decode(bytes)) };
  }
  Atomics.store(state, 0, EMPTY);
  return reply;
}

function signal(state: Int32Array, value: number): void {
  Atomics.store(state, 0, value);
  Atomics.notify(state, 0);
}
