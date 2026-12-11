import { DataTypeNode } from './types';
import { NotSupportedError, RpgError, STATUS_ARRAY_INDEX } from './errors';
import { Pointer, readBytes, writeBytes } from './pointers';
import { decodeNumber, encodeNumber } from './num-codec';

// Tableau déclaré par DIM : valeurs explicitement écrites (values) ; au-delà, un élément fixe vaut `fresh()`.
// Un tableau fixe a toujours `max` éléments ; un tableau DIM(*AUTO : max) n'a que ceux qui ont été écrits.
export interface ArrayStore {
  values: any[];
  max: number;
  auto: boolean;
  type: DataTypeNode;
  heap?: { pointer(): Pointer; length: number; type?: DataTypeNode };   // éléments contigus de `length` octets dans le tas (BASED, %ADDR) ; type : zone numérique codée, absent pour CHAR ; values est alors inutilisé
  fresh: () => any; // valeur initiale d'un élément (une copie neuve pour un élément de DS)
}

export const elementCount = (a: ArrayStore): number => (a.auto ? a.values.length : a.max);

export function outOfRange(name: string, index: number): RpgError {
  return new RpgError(STATUS_ARRAY_INDEX, `Index ${index} hors des limites du tableau ${name.toUpperCase()} (RNX0121)`);
}

// Lecture : 1..%ELEM
export function readElement(a: ArrayStore, name: string, index: number): any {
  if (index < 1 || index > elementCount(a)) throw outOfRange(name, index);
  if (a.heap) {
    const bytes = readBytes(elementPointer(a.heap, index), a.heap.length, name.toUpperCase());
    return a.heap.type ? decodeNumber(bytes, a.heap.type) : bytes;
  }
  return index <= a.values.length ? a.values[index - 1] : a.fresh();
}

// Écriture : 1..DIM ; un tableau *AUTO s'étend jusqu'à l'index (éléments intermédiaires à leur valeur initiale)
export function writeElement(a: ArrayStore, name: string, index: number, value: any): void {
  if (index < 1 || index > a.max) throw outOfRange(name, index);
  if (a.heap) return writeBytes(elementPointer(a.heap, index), a.heap.length, a.heap.type ? encodeNumber(value, a.heap.type) : String(value), name.toUpperCase());
  while (a.values.length < index - 1) a.values.push(a.fresh());
  a.values[index - 1] = value;
}

// Index de arr(*next) : le premier élément après les éléments courants (00121 au-delà de DIM)
export const nextIndex = (a: ArrayStore): number => a.values.length + 1;

// Éléments courants avec leur valeur : un tableau fixe a tous ses DIM éléments (les non écrits valent leur valeur initiale)
export function materialize(a: ArrayStore): any[] {
  assertInValues(a);
  while (a.values.length < elementCount(a)) a.values.push(a.fresh());
  return a.values;
}

// Pointeur sur l'élément index (1..DIM) d'un tableau dans le tas
export const elementPointer = (heap: { pointer(): Pointer; length: number }, index: number): Pointer => {
  const base = heap.pointer();
  return new Pointer(base.block, base.offset + (index - 1) * heap.length);
};

// Les opérations sur le tableau entier (tri, RESET, CLEAR…) passent par values : refusées quand les éléments vivent dans le tas
export function assertInValues(a: ArrayStore): void {
  if (a.heap) throw new NotSupportedError("Opération sur le tableau entier d'un tableau dont les éléments vivent dans le tas (BASED ou %ADDR)");
}
