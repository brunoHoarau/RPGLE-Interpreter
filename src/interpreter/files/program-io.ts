// Entrées-sorties d'un fichier décrit par programme (DISK(n)) : DS <-> enregistrement d'octets, clés en octets
import { ExpressionNode, FileOperationNode } from '../../types';
import { byteSize, decodeField, encodeField } from '../../files/record-codec';
import { evaluate } from '../evaluate/evaluate';
import { InterpreterState, FileState, RecordColumn } from '../state';

// Longueur de la DS : fin de la dernière sous-zone (le mot-clé LEN de DCL-DS n'est pas supporté)
export function dsLength(s: InterpreterState, ds: string): number {
  const shape = s.runtime.getShape(ds);
  if (!shape) throw new Error(`${ds.toUpperCase()} n'est pas une structure de données déclarée`);
  return Math.max(0, ...shape.fields.map(f => f.start - 1 + byteSize(f.type)));
}

// Un fichier décrit par programme se lit et s'écrit par une structure de données : READ fichier ds
export function requireProgramDs(node: FileOperationNode, state: FileState): void {
  const needs = ['read', 'readp', 'reade', 'readpe', 'chain', 'write', 'update'].includes(node.operation);
  if (needs && !node.resultDs) {
    throw new Error(`${node.operation.toUpperCase()} ${state.name} : un fichier décrit par programme (DISK) se lit et s'écrit avec une structure de données (${node.operation.toUpperCase()} ${state.name} ds) (ligne ${node.line})`);
  }
  if (node.fields) throw new Error(`${node.operation.toUpperCase()} ${state.name} : %FIELDS ne s'applique pas à un fichier décrit par programme (ligne ${node.line})`);
  if (node.kds) throw new Error(`${node.operation.toUpperCase()} ${state.name} : %KDS ne s'applique pas à un fichier décrit par programme : passez la DS de clé directement (ligne ${node.line})`);
}

// Enregistrement -> sous-zones de la DS (DS plus courte : fin ignorée ; plus longue : complétée de blancs)
export function copyProgramRecord(s: InterpreterState, record: string, ds: string): void {
  const shape = s.runtime.getShape(ds)!;
  const length = dsLength(s, ds);
  const image = record.slice(0, length).padEnd(length, ' ');
  for (const field of shape.fields) {
    const from = field.start - 1;
    s.runtime.setField(ds, field.name, decodeField(field.type, image.slice(from, from + byteSize(field.type))));
  }
}

// Sous-zones de la DS -> enregistrement de `length` octets (complété de blancs, tronqué) ; sous-zones qui se chevauchent refusées
export function encodeProgramRecord(s: InterpreterState, ds: string, length: number, checkOverlap = true): string {
  const shape = s.runtime.getShape(ds)!;
  const dsLen = dsLength(s, ds);
  const image: string[] = new Array(dsLen).fill(' ');
  const owner: (string | undefined)[] = new Array(dsLen).fill(undefined);
  for (const field of shape.fields) {
    const bytes = encodeField(field.type, s.runtime.getField(ds, field.name));
    for (let i = 0; i < bytes.length; i++) {
      const at = field.start - 1 + i;
      if (checkOverlap && owner[at] !== undefined) {
        throw new Error(`Sous-zones ${owner[at]!.toUpperCase()} et ${field.name.toUpperCase()} de la DS ${ds.toUpperCase()} qui se chevauchent : écriture ambiguë`);
      }
      owner[at] = field.name;
      image[at] = bytes[i];
    }
  }
  return image.join('').slice(0, length).padEnd(length, ' ');
}

// Argument de recherche -> tableau d'octets (un caractère par zone clé virtuelle) ; clé partielle permise, trop longue refusée
export function programKeyBytes(s: InterpreterState, state: FileState, expressions: ExpressionNode[]): any[] {
  if (expressions.length === 0) return [];
  if (expressions.length > 1) throw new Error(`Fichier ${state.name} : une seule valeur de clé (variable, littéral ou DS) est permise, pas ${expressions.length} (KLIST non supporté)`);
  const e = expressions[0];
  let bytes: string;
  const name = e.valueType === 'identifier' ? String(e.value) : undefined;
  if (name && s.runtime.getShape(name)) {
    bytes = encodeProgramRecord(s, name, dsLength(s, name), false);
  } else {
    const value = evaluate(s, e);
    const type = name ? s.runtime.getType(name) : undefined;
    if (type) bytes = encodeField(type, value);
    else if (typeof value === 'string') bytes = value;
    else throw new Error(`Fichier ${state.name} : clé numérique sans type : utilisez une variable typée (packed, zoned, int) pour que ses octets soient connus`);
  }
  if (bytes.length > state.record!.keyLength) {
    throw new Error(`Fichier ${state.name} : clé de ${bytes.length} octets, la clé du fichier en compte ${state.record!.keyLength} (KEYED(*CHAR:${state.record!.keyLength}))`);
  }
  return [...bytes];
}

// Ligne typée -> enregistrement d'octets (colonnes dans l'ordre) ; enregistrement -> valeurs des colonnes (char sans blancs de fin)
export function encodeRow(columns: RecordColumn[], row: any): string {
  const keys = Object.keys(row);
  return columns.map(c => {
    const key = keys.find(k => k.toUpperCase() === c.name);
    return encodeField(c.type, key === undefined ? (c.type.typeName === 'char' ? '' : 0) : row[key]);
  }).join('');
}

export function decodeRow(columns: RecordColumn[], bytes: string): { [column: string]: any } {
  const values: { [column: string]: any } = {};
  for (const c of columns) {
    const value = decodeField(c.type, bytes.slice(c.offset, c.offset + c.size));
    values[c.name] = typeof value === 'string' ? value.replace(/ +$/, '') : value;
  }
  return values;
}

// Texte de l'enregistrement d'une ligne rendue par le fichier
export function recordText(state: FileState, row: any): string {
  return state.record!.columns ? encodeRow(state.record!.columns, row) : String(row.RECORD);
}

// Valeurs à transmettre à WRITE / UPDATE : { RECORD } pour un fichier plat, les colonnes pour une table typée
export function recordFromDs(s: InterpreterState, state: FileState, ds: string): { [zone: string]: any } {
  const bytes = encodeProgramRecord(s, ds, state.record!.length);
  return state.record!.columns ? decodeRow(state.record!.columns, bytes) : { RECORD: bytes };
}
