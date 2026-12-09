// displays.json : VALUES (zone char) et zones système DATE/TIME (hors AREA)
import { condition, isObject } from './conditions';
import { styleOf } from './composition';
import type { Condition } from './conditions';
import type { DisplayField, DisplayFormat } from './definition';
import { normalizeAttributes, SCREEN_BOUNDS } from './definition-window';
import type { Bounds, DisplayAttribute } from './definition-window';
import type { Screen } from './protocol';

export interface SystemField { system: 'DATE' | 'TIME'; row: number; col: number; length: number; editCode?: 'Y'; condition?: Condition; attributes?: DisplayAttribute[] }

// VALUES : liste de chaînes, sensible à la casse ; sans CHECK(LC) la saisie est mise en majuscules, la liste aussi
export function normalizeValues(raw: any, field: DisplayField, where: string): string[] {
  if (!Array.isArray(raw) || raw.some(v => typeof v !== 'string')) throw new Error(`${where} : "values" doit être une liste de chaînes`);
  if (field.type.typeName !== 'char') throw new Error(`${where} : "values" n'est permis que sur une zone char`);
  return raw.map((v: string) => {
    const value = field.lc ? v.replace(/\s+$/, '') : v.replace(/\s+$/, '').toUpperCase();
    if (value.length > field.length) throw new Error(`${where} : valeur '${v}' de "values" plus longue que la zone (${field.length} caractères)`);
    return value;
  });
}

// Zone système : { "system": "DATE"|"TIME", "usage": "O", "row", "col", "editCode"?: "Y" } ; DATE = JJMMAA (6, job *DMY supposé) ou JJ/MM/AA (8, EDTCDE(Y) n insère que des séparateurs), TIME = HH:MM:SS (8)
export function normalizeSystemField(raw: any, where: string, bounds: Bounds = SCREEN_BOUNDS): SystemField {
  const here = `${where}, zone système '${raw.system}'`;
  if (raw.system !== 'DATE' && raw.system !== 'TIME') throw new Error(`${where} : zone système '${raw.system}' inconnue (DATE ou TIME)`);
  if (raw.usage !== 'O') throw new Error(`${here} : usage 'O' obligatoire`);
  if (raw.editCode !== undefined && raw.editCode !== 'Y') throw new Error(`${here} : "editCode" doit être 'Y'`);
  if (raw.editCode !== undefined && raw.system === 'TIME') throw new Error(`${here} : "editCode" n'est permis que sur DATE`);
  const length = raw.system === 'DATE' && raw.editCode === undefined ? 6 : 8;
  const { row, col } = raw;
  if (!Number.isInteger(row) || !Number.isInteger(col)) throw new Error(`${here} : "row" et "col" doivent être des entiers`);
  if (row < 1 || row > bounds.rows || col < 1 || col + length - 1 > bounds.cols) {
    throw new Error(`${here} : la position (${row}, ${col}) sur ${length} colonnes sort de ${bounds.what} de ${bounds.rows} lignes sur ${bounds.cols} colonnes`);
  }
  const field: SystemField = { system: raw.system, row, col, length, condition: condition(raw.if, here) };
  if (raw.editCode) field.editCode = 'Y';
  const attributes = normalizeAttributes(raw.attributes, here);
  if (attributes) field.attributes = attributes;
  return field;
}

const two = (n: number): string => String(n).padStart(2, '0');

function systemValue(f: SystemField, now: Date): string {
  if (f.system === 'TIME') return `${two(now.getHours())}:${two(now.getMinutes())}:${two(now.getSeconds())}`;
  const [yy, mm, dd] = [two(now.getFullYear() % 100), two(now.getMonth() + 1), two(now.getDate())];
  return f.editCode ? `${dd}/${mm}/${yy}` : `${dd}${mm}${yy}`;   // format de date du job supposé *DMY (à vérifier IBM i)
}

// Zones système affichées d'un format ("if" vrai) : sorties, nom synthétique *DATE / *TIME
export function systemFields(definition: DisplayFormat, flags: boolean[], now: Date): Screen['fields'] {
  return (definition.system ?? []).filter(f => (f.condition ?? []).every(c => flags[c.indicator] !== c.negated)).map(f => ({
    name: `*${f.system}`, row: f.row, col: f.col, length: f.length, usage: 'O' as const, numeric: false, value: systemValue(f, now),
    ...(styleOf(f.attributes, flags) ? { style: styleOf(f.attributes, flags) } : {}),
  }));
}

export interface ErrorMessage { text: string; condition?: Condition }

// ERRMSG : liste { text, if? } ; absent = aucun message
export function normalizeErrorMessages(raw: any, where: string): ErrorMessage[] | undefined {
  if (raw === undefined) return undefined;
  if (!Array.isArray(raw)) throw new Error(`${where} : "errorMessages" doit être une liste de { text, if }`);
  return raw.map((m, i) => {
    const here = `${where}, errorMessages[${i}]`;
    if (!isObject(m) || typeof m.text !== 'string' || m.text === '') throw new Error(`${here} : "text" (texte du message) est obligatoire`);
    const when = condition(m.if, here);
    return when ? { text: m.text, condition: when } : { text: m.text };
  });
}
