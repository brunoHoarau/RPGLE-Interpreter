// DS « texte » : une structure de données dont toutes les sous-zones sont CHAR est un tampon d'octets unique
// (un caractère = un octet), ses sous-zones en sont des vues. Initialisé à blancs, puis les valeurs de déclaration
// (INZ) sont écrites à la position de chaque sous-zone, dans l'ordre de déclaration ; les octets hors sous-zone restent
// des blancs. Des sous-zones peuvent se recouvrir (POS, OVERLAY) : elles partagent alors les mêmes octets.
import { DsShape } from './ds-shape';
import { DataTypeNode } from './types';
import { byteLength, coerce } from './datatypes';
import { decodeNumber, encodeNumber, isCodableNumeric } from './num-codec';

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

// Sous-zones CHAR ou numériques codées (packed, zoned, int, uns) : la DS peut vivre dans des octets (tas)
export const isByteBackable = (shape: DsShape): boolean =>
  shape.fields.length > 0 && shape.fields.every(f => (f.type.typeName === 'char' && f.type.length !== undefined) || isCodableNumeric(f.type));

// Première sous-zone qui empêche de poser la DS sur des octets (undefined si aucune)
export const firstUnbackable = (shape: DsShape): { name: string; type: DataTypeNode } | undefined =>
  shape.fields.find(f => !((f.type.typeName === 'char' && f.type.length !== undefined) || isCodableNumeric(f.type)));

// DS ordinaire (objet de valeurs) dont l'adresse est prise : ses sous-zones deviennent des vues codées sur un tampon d'octets, initialisé
// avec les valeurs courantes. Les octets hors sous-zone sont des blancs. Même registre que les DS texte (attach, text).
export function byteBackDs(object: any, shape: DsShape): TextDs {
  const known = registry.get(object);
  if (known) return known;
  const length = Math.max(shape.length ?? 0, ...shape.fields.map(f => f.start - 1 + byteLength(f.type)));
  const current = shape.fields.map(f => object[f.name.toLowerCase()]);
  let own = ' '.repeat(length);
  let storage: Storage = { get: () => own, set: value => { own = value; } };
  const write = (at: number, text: string) => storage.set(storage.get().slice(0, at) + text + storage.get().slice(at + text.length));
  shape.fields.forEach((field, index) => {
    const at = field.start - 1;
    const size = byteLength(field.type);
    const label = field.name.toUpperCase();
    const encode = (value: any): string => field.type.typeName === 'char'
      ? String(value ?? '').slice(0, size).padEnd(size, ' ')
      : encodeNumber(coerce(value ?? 0, field.type, label), field.type);
    Object.defineProperty(object, field.name.toLowerCase(), {
      enumerable: true,
      configurable: true,
      get: () => { const bytes = storage.get().slice(at, at + size); return field.type.typeName === 'char' ? bytes : decodeNumber(bytes, field.type); },
      set: (value: any) => write(at, encode(value)),
    });
    write(at, encode(current[index]));
  });
  const ds: TextDs = {
    length,
    text: () => storage.get(),
    setText: value => storage.set(value.slice(0, length).padEnd(length, ' ')),
    attach: next => { storage = next; },
  };
  registry.set(object, ds);
  return ds;
}
