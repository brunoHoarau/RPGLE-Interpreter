// Variable CHAR dont la valeur vit dans le tas (BASED(pointeur), ou variable dont l'adresse a été prise par %ADDR)
import { DataTypeNode } from './types';
import { Pointer, readBytes, writeBytes } from './pointers';
import { decodeNumber, encodeNumber } from './num-codec';

export interface BasedView {
  pointer(): Pointer;   // lu à chaque accès : la variable suit son pointeur
  length: number;
  type?: DataTypeNode;   // zone numérique (packed, zoned, int, uns) : codée sur `length` octets ; absent : CHAR
}

export function readBased(view: BasedView, name: string): string | number {
  const bytes = readBytes(view.pointer(), view.length, name.toUpperCase());
  return view.type ? decodeNumber(bytes, view.type) : bytes;
}

export function writeBased(view: BasedView, name: string, value: any): void {
  writeBytes(view.pointer(), view.length, view.type ? encodeNumber(value, view.type) : String(value), name.toUpperCase());
}
