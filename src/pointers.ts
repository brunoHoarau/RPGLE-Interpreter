// Pointeurs : tas simulé et valeurs de type POINTER. Un bloc est un tampon d'octets (un caractère = un octet),
// comme les DS texte (ds-text.ts) ; une variable BASED en est une vue.
//
// À vérifier IBM i : %ALLOC ne garantit pas le contenu (ici octets x'00') ; DEALLOC sans (N) laisse le pointeur sur
// la zone libérée (tout accès est alors refusé) ; %REALLOC d'un pointeur non situé en début de bloc (426).
// NON IMPLÉMENTÉ : dans le tas : DIM(*AUTO) (num-codec.ts : packed, zoned, int, uns, float, varchar, date, time, timestamp *ISO)
import { RpgError } from './errors';

export const STATUS_ALLOC_RANGE = 425;     // RNX0425 : longueur demandée hors limites
export const STATUS_STORAGE_ERROR = 426;   // RNX0426 : erreur de gestion du stockage
const MAX_ALLOC = 16776704;

export class Block {
  freed = false;
  // heap : allouée par %ALLOC ; sinon c'est le stockage d'une variable du programme (%ADDR), que DEALLOC et %REALLOC refusent
  constructor(public text: string, readonly heap = false) {}
}

export class Pointer {
  constructor(readonly block: Block | null, readonly offset = 0) {}
}

// POINTER(*PROC) : désigne un point d'entrée par son nom (interpreter/proc-pointers.ts), jamais une adresse de données
export class ProcPointer extends Pointer {
  constructor(readonly entry: string) { super(null); }
}

export const NULL_POINTER = new Pointer(null);
export const isPointer = (value: any): value is Pointer => value instanceof Pointer;
export const samePointer = (a: Pointer, b: Pointer): boolean => a instanceof ProcPointer || b instanceof ProcPointer
  ? a instanceof ProcPointer && b instanceof ProcPointer && a.entry === b.entry
  : a.block === b.block && a.offset === b.offset;

export function allocate(size: number): Pointer {
  if (!Number.isInteger(size) || size < 1 || size > MAX_ALLOC) {
    throw new RpgError(STATUS_ALLOC_RANGE, `%ALLOC(${size}) : longueur hors limites, 1 à ${MAX_ALLOC} attendus (statut 00425)`);
  }
  return new Pointer(new Block('\0'.repeat(size), true));
}

// Début d'un bloc vivant, sinon erreur 426
function liveStart(p: Pointer, what: string): Block {
  if (!p.block) throw new RpgError(STATUS_STORAGE_ERROR, `${what} : pointeur *NULL (statut 00426)`);
  if (p.block.freed) throw new RpgError(STATUS_STORAGE_ERROR, `${what} : zone déjà libérée (statut 00426)`);
  if (!p.block.heap) throw new RpgError(STATUS_STORAGE_ERROR, `${what} : le pointeur désigne le stockage d'une variable du programme, pas une zone allouée (statut 00426)`);
  if (p.offset !== 0) throw new RpgError(STATUS_STORAGE_ERROR, `${what} : le pointeur ne désigne pas le début de la zone allouée (statut 00426)`);
  return p.block;
}

export function reallocate(p: Pointer, size: number): Pointer {
  const block = liveStart(p, '%REALLOC');
  if (!Number.isInteger(size) || size < 1 || size > MAX_ALLOC) {
    throw new RpgError(STATUS_ALLOC_RANGE, `%REALLOC(${size}) : longueur hors limites, 1 à ${MAX_ALLOC} attendus (statut 00425)`);
  }
  block.text = block.text.length >= size ? block.text.slice(0, size) : block.text.padEnd(size, '\0');
  return p;
}

// DEALLOC : sans erreur sur *NULL
export function free(p: Pointer): void {
  if (p.block) liveStart(p, 'DEALLOC').freed = true;
}

// Octets visés par une variable basée de `length` octets ; label : nom de la variable, pour les messages
function checked(p: Pointer, length: number, label: string): Block {
  if (!p.block) throw new Error(`Variable basée ${label} : son pointeur vaut *NULL`);
  if (p.block.freed) throw new Error(`Variable basée ${label} : la zone désignée par son pointeur a été libérée`);
  if (p.offset < 0 || p.offset + length > p.block.text.length) {
    throw new Error(`Variable basée ${label} : ${length} octets à l'offset ${p.offset} dépasse la zone allouée (${p.block.text.length} octets)`);
  }
  return p.block;
}

export function readBytes(p: Pointer, length: number, label: string): string {
  return checked(p, length, label).text.slice(p.offset, p.offset + length);
}

export function writeBytes(p: Pointer, length: number, value: string, label: string): void {
  const block = checked(p, length, label);
  block.text = block.text.slice(0, p.offset) + value.slice(0, length).padEnd(length, ' ') + block.text.slice(p.offset + length);
}
