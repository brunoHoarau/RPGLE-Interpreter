// DS « texte » : une structure de données dont toutes les sous-zones sont CHAR est un tampon d'octets unique
// (un caractère = un octet), ses sous-zones en sont des vues. Initialisé à blancs, puis les valeurs de déclaration
// (INZ) sont écrites à la position de chaque sous-zone, dans l'ordre de déclaration ; les octets hors sous-zone restent
// des blancs. Des sous-zones peuvent se recouvrir (POS, OVERLAY) : elles partagent alors les mêmes octets.
import { DsShape } from './ds-shape';

export interface TextDs {
  length: number;
  text(): string;
  setText(value: string): void;   // copie à gauche, complétée de blancs à droite ou tronquée à la longueur de la DS
  attach(storage: Storage): void;   // les octets de la DS vivent désormais dans ce stockage (variable BASED, %ADDR) ; le contenu courant n'est pas recopié
}

// Lieu où vivent les octets d'une DS texte
export interface Storage { get(): string; set(value: string): void }

const registry = new WeakMap<object, TextDs>();

// Tampon de la DS (objet renvoyé par Runtime.getVariable), undefined si ce n'est pas une DS texte
export const textDsOf = (value: any): TextDs | undefined => (typeof value === 'object' && value !== null ? registry.get(value) : undefined);

// Toutes les sous-zones CHAR de longueur connue, au moins une
export const isTextShape = (shape: DsShape): boolean =>
  shape.fields.length > 0 && shape.fields.every(f => f.type.typeName === 'char' && f.type.length !== undefined);

// Objet à accesseurs énumérables (clés en minuscules) sur un tampon ; `initial` : valeurs de déclaration par clé minuscule
export function createTextDs(shape: DsShape, initial: { [key: string]: any }, declared: { inz?: boolean }[] = []): any {
  const end = Math.max(...shape.fields.map(f => f.start - 1 + f.type.length!));   // sans LEN : fin maximale des sous-zones
  const length = Math.max(shape.length ?? 0, end);
  let own = ' '.repeat(length);
  let storage: Storage = { get: () => own, set: value => { own = value; } };
  const write = (at: number, size: number, value: any) => {
    const text = String(value ?? '').slice(0, size).padEnd(size, ' ');
    const current = storage.get();
    storage.set(current.slice(0, at) + text + current.slice(at + size));
  };
  const object: any = {};
  shape.fields.forEach((field, index) => {
    const at = field.start - 1;
    const size = field.type.length!;
    Object.defineProperty(object, field.name.toLowerCase(), {
      enumerable: true,
      configurable: true,
      get: () => storage.get().slice(at, at + size),
      set: (value: any) => write(at, size, value),
    });
    if (declared[index]?.inz !== false) write(at, size, initial[field.name.toLowerCase()]);   // dans l'ordre de déclaration : le dernier INZ gagne
  });
  registry.set(object, {
    length,
    text: () => storage.get(),
    setText: value => storage.set(value.slice(0, length).padEnd(length, ' ')),
    attach: next => { storage = next; },
  });
  return object;
}
