// Fenêtres 5250 (WINDOW), attributs d'affichage, ASSUME et USRRSTDSP de displays.json : validation
import { condition, isObject } from './conditions';
import type { Condition } from './conditions';
import type { DisplayFormat } from './definition';

export const SCREEN_ROWS = 24;
export const SCREEN_COLS = 80;

export interface DisplayWindow {
  row: number; col: number; height: number; width: number;   // 1-based, sur l'écran 24 x 80
  title?: string;
  border?: { color?: string; attributes: string[] };
  noMsgLine: boolean;                                         // pas de ligne de message dans la fenêtre
}

// Attributs d'affichage (HI, RI, UL, couleur...) : cosmétiques, conservés sans effet
export interface DisplayAttribute { attributes: string[]; color?: string; condition?: Condition }

// Zone de coordonnées d'un format : l'écran, ou l'intérieur de la fenêtre (coordonnées relatives, 1-based)
export interface Bounds { rows: number; cols: number; what: string }
export const SCREEN_BOUNDS: Bounds = { rows: SCREEN_ROWS, cols: SCREEN_COLS, what: "l'écran" };

export function boundsOf(window: DisplayWindow | undefined): Bounds {
  return window ? { rows: window.height, cols: window.width, what: 'la fenêtre' } : SCREEN_BOUNDS;
}

const positive = (v: any): boolean => Number.isInteger(v) && v >= 1;

// Bordure et titre sont à l'extérieur de la zone height x width : pas de marge exigée (à vérifier IBM i)
export function normalizeWindow(raw: any, where: string): DisplayWindow {
  const here = `${where}, fenêtre`;
  if (!isObject(raw)) throw new Error(`${here} : "window" doit être un objet { row, col, height, width }`);
  for (const key of ['row', 'col', 'height', 'width']) {
    if (!positive(raw[key])) throw new Error(`${here} : "${key}" doit être un entier de 1 ou plus`);
  }
  if (raw.row + raw.height - 1 > SCREEN_ROWS || raw.col + raw.width - 1 > SCREEN_COLS) {
    throw new Error(`${here} : la fenêtre (${raw.row}, ${raw.col}) de ${raw.height} lignes sur ${raw.width} colonnes sort de l'écran de ${SCREEN_ROWS} lignes sur ${SCREEN_COLS} colonnes`);
  }
  const window: DisplayWindow = { row: raw.row, col: raw.col, height: raw.height, width: raw.width, noMsgLine: false };
  if (raw.title !== undefined) {
    if (typeof raw.title !== 'string') throw new Error(`${here} : "title" doit être un texte`);
    window.title = raw.title;
  }
  if (raw.noMsgLine !== undefined) {
    if (typeof raw.noMsgLine !== 'boolean') throw new Error(`${here} : "noMsgLine" doit être vrai ou faux`);
    window.noMsgLine = raw.noMsgLine;
  }
  if (raw.border !== undefined) {
    if (!isObject(raw.border)) throw new Error(`${here} : "border" doit être un objet { color, attributes }`);
    if (raw.border.color !== undefined && typeof raw.border.color !== 'string') throw new Error(`${here} : "border.color" doit être un texte`);
    window.border = { attributes: textList(raw.border.attributes ?? [], `${here} : "border.attributes"`) };
    if (raw.border.color !== undefined) window.border.color = raw.border.color;
  }
  return window;
}

function textList(raw: any, what: string): string[] {
  if (!Array.isArray(raw) || !raw.every(a => typeof a === 'string' && a !== '')) throw new Error(`${what} doit être une liste de textes`);
  return raw;
}

export function normalizeAttributes(raw: any, where: string): DisplayAttribute[] | undefined {
  if (raw === undefined) return undefined;
  if (!Array.isArray(raw)) throw new Error(`${where} : "attributes" doit être une liste d'objets { attributes, color, if }`);
  return raw.map(a => {
    if (!isObject(a)) throw new Error(`${where} : "attributes" : chaque élément doit être un objet { attributes, color, if }`);
    const attribute: DisplayAttribute = { attributes: textList(a.attributes, `${where} : "attributes"`), color: undefined, condition: condition(a.if, where) };
    if (a.color !== undefined) {
      if (typeof a.color !== 'string') throw new Error(`${where} : "color" doit être un texte`);
      attribute.color = a.color;
    }
    return attribute;
  });
}

export function normalizeFlag(raw: any, name: string, where: string): boolean {
  if (raw !== undefined && typeof raw !== 'boolean') throw new Error(`${where} : "${name}" doit être vrai ou faux`);
  return raw ?? false;
}

// Sous-fichier dans la fenêtre de son contrôle (zones de l'enregistrement relatives à cette fenêtre) :
// zones dans la largeur, SFLPAG dans la hauteur moins les lignes du contrôle, sans les recouvrir. Message de refus ou undefined.
export function windowLayoutError(control: DisplayFormat, record: DisplayFormat, height: number): string | undefined {
  const w = control.window;
  if (!w) return undefined;
  const shown = record.fields.filter(f => f.usage !== 'H');
  const wide = shown.find(f => f.col! + f.length - 1 > w.width);
  if (wide) return `zone '${wide.name}' du sous-fichier : la position (${wide.row}, ${wide.col}) sur ${wide.length} colonnes sort de la fenêtre de ${w.height} lignes sur ${w.width} colonnes`;
  const page = control.control!.page;
  const lines = page * height;
  const taken = new Set([...control.fields.filter(f => f.usage !== 'H').map(f => f.row!), ...control.constants.map(c => c.row)]);
  const first = shown.length === 0 ? 1 : Math.min(...shown.map(f => f.row!));
  const last = first + lines - 1;
  if (lines > w.height - taken.size) {
    return `SFLPAG ${page} enregistrement(s) de ${height} ligne(s), soit ${lines} ligne(s), ne tient pas dans la fenêtre de ${w.height} lignes (${taken.size} ligne(s) occupée(s) par les constantes et zones du contrôle)`;
  }
  if (last > w.height) return `SFLPAG : la page (lignes ${first} à ${last}) sort de la fenêtre de ${w.height} lignes`;
  const clash = [...taken].find(row => row >= first && row <= last);
  if (clash !== undefined) return `SFLPAG : la page (lignes ${first} à ${last}) recouvre la ligne ${clash} du contrôle`;
  return undefined;
}
