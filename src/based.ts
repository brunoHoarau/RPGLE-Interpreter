// Variable CHAR dont la valeur vit dans le tas (BASED(pointeur), ou variable dont l'adresse a été prise par %ADDR)
import { Pointer, readBytes, writeBytes } from './pointers';

export interface BasedView {
  pointer(): Pointer;   // lu à chaque accès : la variable suit son pointeur
  length: number;
}

export const readBased = (view: BasedView, name: string): string => readBytes(view.pointer(), view.length, name.toUpperCase());
export const writeBased = (view: BasedView, name: string, value: string): void => writeBytes(view.pointer(), view.length, value, name.toUpperCase());
