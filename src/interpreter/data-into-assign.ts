// DATA-INTO : transfert des valeurs d'un document JSON déjà lu vers la variable RPG (scalaire, DS, tableau de scalaires ou de DS).
// Règles de nommage et de manquants/en trop : voir data-into.ts.
import { DataTypeNode } from '../types';
import { RpgError } from '../errors';
import { coerce } from '../datatypes';
import { isDateTimeType, parseIso, DateTimeKind } from '../datetime';
import { InterpreterState } from './state';

export const STATUS_DOC_MISMATCH = 356;   // Le document ne correspond pas à la variable RPG

export interface IntoOptions {
  case: 'lower' | 'upper' | 'any';
  caseGiven: boolean;   // sans option case, le path se compare tel quel (doc IBM : sensible à la casse)
  trim: boolean;
  allowMissing: boolean;
  allowExtra: boolean;
}

export const mismatch = (what: string): RpgError => new RpgError(STATUS_DOC_MISMATCH, `DATA-INTO : ${what} (statut 00356)`);

// Nom du document comparé à un nom RPG (ou à un segment de path) selon l'option case
export function sameName(documentName: string, rpgName: string, option: IntoOptions['case']): boolean {
  if (option === 'lower') return documentName === rpgName.toLowerCase();
  if (option === 'upper') return documentName === rpgName.toUpperCase();
  return documentName.toUpperCase() === rpgName.toUpperCase();
}

const isObject = (v: any): boolean => typeof v === 'object' && v !== null && !Array.isArray(v);
const isPrimitive = (v: any): boolean => v === null || typeof v !== 'object';

// Valeur JSON vers la valeur du type RPG : même règles que %INT, %DEC, %DATE... ; null : texte vide
export function convert(value: any, type: DataTypeNode | undefined, label: string, options: IntoOptions): any {
  if (!type) throw mismatch(`type de ${label} inconnu`);
  if (!isPrimitive(value)) throw mismatch(`${label} reçoit une structure ou un tableau du document, une valeur simple est attendue`);
  switch (type.typeName) {
    case 'char': case 'varchar': {
      if (typeof value === 'boolean') throw mismatch(`${label} (caractère) reçoit un booléen`);
      let text = value === null ? '' : String(value);
      if (options.trim) text = text.trim().replace(/\s+/g, ' ');
      if (type.length !== undefined && text.length > type.length) throw mismatch(`${label} : texte de ${text.length} caractères pour ${type.length} (statut exact à vérifier IBM i)`);
      return coerce(text, type, label);
    }
    case 'int': case 'uns': case 'packed': case 'zoned': case 'float': {
      const text = typeof value === 'string' ? value.trim() : value;
      if (typeof text === 'boolean' || text === null || (typeof text === 'string' && !/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(text))) {
        throw mismatch(`${label} (numérique) reçoit une valeur non numérique`);
      }
      return coerce(Number(text), type, label);
    }
    case 'ind': {
      if (typeof value === 'boolean') return value;
      if (value === '1' || value === '0') return value === '1';
      throw mismatch(`${label} (indicateur) reçoit une valeur autre que true, false, '1' ou '0'`);
    }
    case 'date': case 'time': case 'timestamp': {
      const parsed = typeof value === 'string' ? parseIso(type.typeName as DateTimeKind, value.trim()) : undefined;
      if (!parsed) throw mismatch(`${label} reçoit une valeur qui n'est pas ${type.typeName.toUpperCase()} *ISO valide`);
      return parsed;
    }
    default:
      throw mismatch(`${label} : type ${type.typeName.toUpperCase()} non supporté par DATA-INTO`);
  }
}

// Sous-zones d'une DS ou d'un élément de tableau de DS : valeurs à écrire, clés absentes et clés en trop contrôlées
export function dsEntries(s: InterpreterState, dsName: string, node: any, options: IntoOptions): [string, any][] {
  if (!isObject(node)) throw mismatch(`${dsName.toUpperCase()} (structure de données) reçoit une valeur qui n'est pas un objet`);
  const shape = s.runtime.getShape(dsName)!;
  const keys = Object.keys(node);
  const used = new Set<string>();
  const entries: [string, any][] = [];
  for (const field of shape.fields) {
    const key = keys.find(k => sameName(k, field.name, options.case));
    if (key === undefined) {
      if (!options.allowMissing) throw mismatch(`le document n'a pas de valeur pour la sous-zone ${dsName.toUpperCase()}.${field.name.toUpperCase()} (allowmissing=no)`);
      continue;
    }
    used.add(key);
    entries.push([field.name, convert(node[key], field.type, `${dsName.toUpperCase()}.${field.name.toUpperCase()}`, options)]);
  }
  const extra = keys.find(k => !used.has(k));
  if (extra !== undefined && !options.allowExtra) throw mismatch(`le document a une clé « ${extra} » sans sous-zone dans ${dsName.toUpperCase()} (allowextra=no)`);
  return entries;
}

// Cible tableau : éléments du document dans l'ordre ; en trop selon allowextra, en moins permis
export function assignArray(s: InterpreterState, name: string, node: any, options: IntoOptions): void {
  const label = name.toUpperCase();
  if (!Array.isArray(node)) throw mismatch(`${label} (tableau) reçoit une valeur qui n'est pas un tableau`);
  const store = s.runtime.array(name);
  if (store.auto) throw mismatch(`${label} : DIM(*AUTO) non supporté par DATA-INTO`);
  if (node.length > store.max && !options.allowExtra) throw mismatch(`le document a ${node.length} éléments pour ${label} DIM(${store.max}) (allowextra=no)`);
  const isDs = s.runtime.isDsArray(name);
  node.slice(0, store.max).forEach((item: any, i: number) => {
    if (isDs) s.runtime.setElementFields(name, i + 1, dsEntries(s, name, item, options));
    else s.runtime.setElement(name, i + 1, convert(item, store.type, `${label}(${i + 1})`, options));
  });
}
