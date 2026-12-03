// DCL-F DISK(n) : fichier décrit par programme. L'enregistrement est une zone RECORD ; la clé KEYED(*CHAR:k) KEYLOC(p)
// est exposée comme k zones virtuelles d'un octet (K1..Kk), pour qu'une clé partielle soit un préfixe d'octets.
import { FileDeclarationNode, DataTypeNode } from '../../types';
import { NativeFile } from '../../files';
import { InterpreterState, FileState } from '../state';
import { findTable } from './layout';

const CHAR = (length: number): DataTypeNode => ({ type: 'DataType', typeName: 'char', length });

export function keyZones(keyLength: number): string[] {
  return Array.from({ length: keyLength }, (_, i) => `K${i + 1}`);
}

export function declareProgramDescribedFile(s: InterpreterState, node: FileDeclarationNode, local: boolean): void {
  const name = node.name.toUpperCase();
  const length = node.recordLength!;
  const table = findTable(s, node.extfile ?? name);
  if (table.recordLength === undefined) {
    throw new Error(`Fichier ${name} : DISK(${length}) exige un fichier plat dans context/tables.json ({ "recordLength": ${length}, "rows": [...] })`);
  }
  if (table.recordLength !== length) {
    throw new Error(`Fichier ${name} : longueur d'enregistrement ${length} déclarée, ${table.recordLength} dans tables.json (vérification de niveau CPF4131 non simulée)`);
  }
  const display = s.displays.get(name);
  if (display) throw new Error(`Fichier ${name} : le nom ${name} est déjà utilisé par le fichier écran ${display.file}`);
  const other = s.files.get(name);
  if (other) throw new Error(`Fichier ${name} : le nom ${name} est déjà utilisé par le fichier ${other.file.name}`);
  const zones = node.keyLength === undefined ? [] : keyZones(node.keyLength);
  const loc = node.keyLoc ?? 1;
  const virtualKeys = Object.fromEntries(zones.map((zone, i) => [zone, (row: any) => String(row.RECORD)[loc - 1 + i]]));
  const fields = [{ name: 'RECORD', type: CHAR(length) }, ...zones.map(zone => ({ name: zone, type: CHAR(1) }))];
  table.locks ??= new WeakMap();
  const file = new NativeFile(name, name, fields, zones, () => table.data,
    { rowsDeleted: () => table.deletedRows === true, revision: () => table.revision ?? 0, updatable: node.usage.update || node.usage.delete,
      uniqueKeys: table.unique && zones.length > 0 ? zones : undefined, locks: table.locks as WeakMap<object, NativeFile>,
      changed: () => { table.revision = (table.revision ?? 0) + 1; }, virtualKeys });
  const state: FileState = { file, open: !node.usropn, eof: false, found: false, equal: false, usage: node.usage, table, variables: new Map(),
    realFormat: name, name, status: 0, infds: node.infds, local, record: { length, keyLoc: loc, keyLength: node.keyLength ?? 0 } };
  s.files.set(name, state);
}
