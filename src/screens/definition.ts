// Description des fichiers écran (displays.json) : types normalisés et validation au chargement.
import type { DataTypeNode } from '../types';
import { parseFieldType } from '../files/field-types';
import { condition, indicator, isObject } from './conditions';
import type { Condition } from './conditions';
import { normalizeControl, normalizeSubfile, validateSubfiles } from './definition-subfile';
import type { ControlSpec, SubfileSpec } from './definition-subfile';
import { boundsOf, normalizeAttributes, normalizeFlag, normalizeWindow, SCREEN_BOUNDS } from './definition-window';
import type { Bounds, DisplayAttribute, DisplayWindow } from './definition-window';
import { normalizeErrorMessages, normalizeSystemField, normalizeValues } from './definition-special';
import type { ErrorMessage, SystemField } from './definition-special';

export type { Condition };
export type { ErrorMessage };
export type { ControlSpec, SubfileSpec, DisplayAttribute, DisplayWindow, SystemField };

// Touche normalisée (CA03, CF05, PAGEUP, PAGEDOWN) -> indicateur de réponse, ou null (touche autorisée sans indicateur)
export type KeyMap = Map<string, number | null>;

export interface DisplayConstant { row: number; col: number; text: string; condition?: Condition; attributes?: DisplayAttribute[] }

export interface DisplayField {
  name: string;
  type: DataTypeNode;
  usage: 'I' | 'O' | 'B' | 'H';
  row?: number;
  col?: number;
  length: number;
  condition?: Condition;
  lc?: boolean;                    // saisie char conservée en minuscules (équivalent DDS CHECK(LC))
  values?: string[];               // VALUES : valeurs char permises ('' = blanc)
  attributes?: DisplayAttribute[];
  fold: boolean;                   // masquée en forme tronquée du sous-fichier (SFLDROP)
}

export interface DisplayFormat {
  keys: KeyMap; constants: DisplayConstant[]; fields: DisplayField[];
  errorMessages?: ErrorMessage[];   // ERRMSG : messages d'erreur du format, affichés ligne 24 quand leur condition est vraie
  system?: SystemField[];           // zones système DATE/TIME : hors AREA
  subfile?: SubfileSpec;            // format sous-fichier (DDS SFL)
  control?: ControlSpec;            // format contrôle de sous-fichier (DDS SFLCTL)
  overlay: boolean;                 // OVERLAY : ne vide pas l'écran à l'écriture
  window?: DisplayWindow;           // format fenêtre (DDS WINDOW) : coordonnées relatives à la fenêtre
  assume: boolean;                  // ASSUME : le format n'efface pas l'écran dessous, sans zone de saisie
  userRestore: boolean;             // USRRSTDSP : la restauration de l'écran dessous est à la charge du programme
}

export interface DisplayFileDefinition { indara: boolean; keys: KeyMap; formats: { [name: string]: DisplayFormat } }

const KEY_SYNONYMS = new Map([['ROLLDOWN', 'PAGEUP'], ['ROLLUP', 'PAGEDOWN']]);

// Valide displays.json et le convertit ; les erreurs citent le chemin du fichier
export function normalizeDisplays(raw: any, path: string): { [file: string]: DisplayFileDefinition } {
  if (!isObject(raw)) throw new Error(`Fichier ${path} invalide : un objet { fichier écran: description } est attendu`);
  const result: { [file: string]: DisplayFileDefinition } = {};
  for (const name of Object.keys(raw)) {
    requireUpper(name, `Fichier écran '${name}'`, path);
    result[name] = normalizeFile(raw[name], `Fichier écran '${name}' de ${path}`);
  }
  return result;
}

function normalizeFile(raw: any, where: string): DisplayFileDefinition {
  if (!isObject(raw)) throw new Error(`${where} : un objet est attendu`);
  if (raw.indara !== undefined && typeof raw.indara !== 'boolean') {
    throw new Error(`${where} : "indara" doit être vrai ou faux`);
  }
  const keys = normalizeKeys(raw.keys, where);
  rejectCaAndCf(keys, where);
  const formats: { [name: string]: DisplayFormat } = {};
  if (raw.formats !== undefined && !isObject(raw.formats)) throw new Error(`${where} : "formats" doit être un objet`);
  for (const name of Object.keys(raw.formats ?? {})) {
    requireUpper(name, `format '${name}'`, where);
    formats[name] = normalizeFormat(raw.formats[name], `${where}, format '${name}'`, keys);
  }
  validateSubfiles(formats, where);
  return { indara: raw.indara ?? false, keys, formats };
}

function normalizeFormat(raw: any, where: string, fileKeys: KeyMap): DisplayFormat {
  if (!isObject(raw)) throw new Error(`${where} : un objet est attendu`);
  const keys = normalizeKeys(raw.keys, where);
  for (const key of keys.keys()) {
    if (fileKeys.has(key)) throw new Error(`${where} : touche '${key}' définie au niveau du fichier et au format`);
  }
  rejectCaAndCf(new Map([...fileKeys, ...keys]), where);
  const list = (value: any, what: string): any[] => {
    if (value === undefined) return [];
    if (!Array.isArray(value)) throw new Error(`${where} : "${what}" doit être une liste`);
    return value;
  };
  rejectWindowOnSubfile(raw, where);
  const window = raw.window === undefined ? undefined : normalizeWindow(raw.window, where);
  const bounds = boundsOf(window);
  const constants = list(raw.constants, 'constants').map(c => normalizeConstant(c, where, bounds));
  const fields: DisplayField[] = [];
  const system: SystemField[] = [];
  for (const f of list(raw.fields, 'fields')) {
    if (isObject(f) && f.system !== undefined) {
      if (raw.subfile !== undefined) throw new Error(`${where}, zone système '${f.system}' : non permise dans un format sous-fichier`);
      system.push(normalizeSystemField(f, where, bounds));
      continue;
    }
    const field = normalizeField(f, where, bounds);
    if (fields.some(other => other.name === field.name)) {
      throw new Error(`${where}, zone '${field.name}' : zone en double dans le format`);
    }
    fields.push(field);
  }
  if (raw.overlay !== undefined && typeof raw.overlay !== 'boolean') throw new Error(`${where} : "overlay" doit être vrai ou faux`);
  if (raw.subfile !== undefined && raw.control !== undefined) throw new Error(`${where} : un format ne peut être à la fois sous-fichier et contrôle`);
  const assume = normalizeFlag(raw.assume, 'assume', where);
  const input = fields.find(f => f.usage === 'I' || f.usage === 'B');
  if (assume && input) throw new Error(`${where}, zone '${input.name}' : un format ASSUME n'a pas de zone de saisie (usage I ou B)`);
  const format: DisplayFormat = { keys, constants, fields, overlay: raw.overlay ?? false, assume, userRestore: normalizeFlag(raw.userRestore, 'userRestore', where) };
  if (window) format.window = window;
  if (system.length > 0) format.system = system;
  const errorMessages = normalizeErrorMessages(raw.errorMessages, where);
  if (errorMessages) format.errorMessages = errorMessages;
  if (raw.subfile !== undefined) format.subfile = normalizeSubfile(raw.subfile, where);
  if (raw.control !== undefined) format.control = normalizeControl(raw.control, where, fields);
  const folded = fields.find(f => f.fold);
  if (folded && format.subfile === undefined) {
    throw new Error(`${where}, zone '${folded.name}' : "fold" n'est permis que dans un format sous-fichier`);
  }
  return format;
}

// En DDS, WINDOW se déclare sur le contrôle (SFLCTL) ; l'enregistrement (SFL) se positionne dans la fenêtre du contrôle
function rejectWindowOnSubfile(raw: any, where: string): void {
  if (raw.window !== undefined && raw.subfile !== undefined) {
    throw new Error(`${where} : la fenêtre d'un sous-fichier se déclare sur le format contrôle, pas sur l'enregistrement`);
  }
}

function normalizeKeys(raw: any, where: string): KeyMap {
  const keys: KeyMap = new Map();
  if (raw === undefined) return keys;
  if (!isObject(raw)) throw new Error(`${where} : "keys" doit être un objet touche -> indicateur`);
  for (const written of Object.keys(raw)) {
    const key = normalizeKey(written);
    if (key === undefined) throw new Error(`${where} : touche '${written}' inconnue (CA01-CA24, CF01-CF24, PAGEUP, PAGEDOWN)`);
    if (keys.has(key)) throw new Error(`${where} : touche '${key}' définie deux fois`);
    const value = raw[written];
    if (value !== null && !(typeof value === 'string' && /^\d+$/.test(value))) {
      throw new Error(`${where} : touche '${written}' : indicateur "01" à "99" ou null attendu`);
    }
    keys.set(key, value === null ? null : indicator(value, `${where} : touche '${written}'`));
  }
  return keys;
}

// Impossible en DDS : CAnn et CFnn pour la même touche
function rejectCaAndCf(keys: KeyMap, where: string): void {
  for (const key of keys.keys()) {
    if (key.startsWith('CA') && keys.has(`CF${key.slice(2)}`)) {
      throw new Error(`${where} : touches '${key}' et 'CF${key.slice(2)}' déclarées toutes deux pour la même touche`);
    }
  }
}

function normalizeKey(written: string): string | undefined {
  const synonym = KEY_SYNONYMS.get(written);
  if (synonym) return synonym;
  if (written === 'PAGEUP' || written === 'PAGEDOWN') return written;
  const m = /^(CA|CF)(\d\d)$/.exec(written);
  return m && Number(m[2]) >= 1 && Number(m[2]) <= 24 ? written : undefined;
}

function normalizeConstant(raw: any, where: string, bounds: Bounds): DisplayConstant {
  const here = `${where}, constante`;
  if (!isObject(raw) || typeof raw.text !== 'string' || raw.text === '') {
    throw new Error(`${here} : "row", "col" et "text" sont attendus`);
  }
  const { row, col } = position(raw, raw.text.length, here, bounds);
  const constant: DisplayConstant = { row, col, text: raw.text, condition: condition(raw.if, here) };
  const attributes = normalizeAttributes(raw.attributes, here);
  if (attributes) constant.attributes = attributes;
  return constant;
}

function normalizeField(raw: any, where: string, bounds: Bounds): DisplayField {
  if (!isObject(raw) || typeof raw.name !== 'string') throw new Error(`${where} : chaque zone doit avoir un "name"`);
  const here = `${where}, zone '${raw.name}'`;
  requireUpper(raw.name, `zone '${raw.name}'`, where);
  if (!['I', 'O', 'B', 'H'].includes(raw.usage)) {
    throw new Error(`${here} : usage '${raw.usage}' inconnu (I, O, B ou H)`);
  }
  const type = typeof raw.type === 'string' ? parseFieldType(raw.type) : undefined;
  if (!type) throw new Error(`${here} : type '${raw.type}' invalide`);
  if (type.typeName !== 'char' && type.typeName !== 'zoned') {
    throw new Error(`${here} : seuls les types char(n) ou zoned(p:d) sont acceptés (type '${raw.type}')`);
  }
  const length = type.length as number;
  const decimals = type.decimals ?? 0;
  if (type.typeName === 'char' ? length < 1 : length < 1 || length > 63 || decimals > length) {
    throw new Error(`${here} : longueur invalide pour le type '${raw.type}' (char : 1 ou plus ; zoned : 1 à 63 chiffres, décimales <= chiffres)`);
  }
  if (raw.fold !== undefined && typeof raw.fold !== 'boolean') throw new Error(`${here} : "fold" doit être vrai ou faux`);
  const field: DisplayField = { name: raw.name, type, usage: raw.usage, length, condition: condition(raw.if, here), fold: raw.fold === true };
  if (raw.lc !== undefined) {
    if (typeof raw.lc !== 'boolean') throw new Error(`${here} : "lc" doit être vrai ou faux`);
    if (type.typeName !== 'char') throw new Error(`${here} : "lc" n'est permis que sur une zone char`);
    if (raw.lc) field.lc = true;
  }
  if (raw.values !== undefined) field.values = normalizeValues(raw.values, field, here);
  if (raw.usage !== 'H') {
    if (raw.row === undefined || raw.col === undefined) throw new Error(`${here} : "row" et "col" sont obligatoires (sauf usage H)`);
    Object.assign(field, position(raw, length, here, bounds));
  }
  const attributes = normalizeAttributes(raw.attributes, here);
  if (attributes) field.attributes = attributes;
  return field;
}

// Position 1-based d'une zone ou d'une constante : doit tenir dans l'écran 24 x 80 (ou dans la fenêtre du format)
function position(raw: any, length: number, where: string, bounds: Bounds = SCREEN_BOUNDS): { row: number; col: number } {
  const { row, col } = raw;
  if (!Number.isInteger(row) || !Number.isInteger(col)) throw new Error(`${where} : "row" et "col" doivent être des entiers`);
  if (row < 1 || row > bounds.rows || col < 1 || col + length - 1 > bounds.cols) {
    throw new Error(`${where} : la position (${row}, ${col}) sur ${length} colonnes sort de ${bounds.what} de ${bounds.rows} lignes sur ${bounds.cols} colonnes`);
  }
  return { row, col };
}

function requireUpper(name: string, what: string, where: string): void {
  if (name !== name.toUpperCase()) throw new Error(`${where} : ${what} : le nom doit être en majuscules`);
}

