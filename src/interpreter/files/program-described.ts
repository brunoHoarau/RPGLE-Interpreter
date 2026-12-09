import { participationHook, openCommit } from '../commitment';
// DCL-F DISK(n) : fichier décrit par programme. L'enregistrement est une zone RECORD ; la clé KEYED(*CHAR:k) KEYLOC(p)
// est exposée comme k zones virtuelles d'un octet (K1..Kk), pour qu'une clé partielle soit un préfixe d'octets.
import { FileDeclarationNode, DataTypeNode } from '../../types';
import { byteSize } from '../../files/record-codec';
import { NativeFile } from '../../files';
import { InterpreterState, FileState, RecordColumn } from '../state';
import { TableDefinition } from '../../context';
import { NotSupportedError } from '../../errors';
import { findTable, tableFields } from './layout';
import { encodeRow } from './program-io';

const CHAR = (length: number): DataTypeNode => ({ type: 'DataType', typeName: 'char', length });

export function keyZones(keyLength: number): string[] {
  return Array.from({ length: keyLength }, (_, i) => `K${i + 1}`);
}

export function declareProgramDescribedFile(s: InterpreterState, node: FileDeclarationNode, local: boolean): void {
  const name = node.name.toUpperCase();
  const length = node.recordLength!;
  const table = findTable(s, node.extfile ?? name);
  const columns = table.recordLength === undefined ? typedColumns(table, node.extfile ?? name, name, length) : undefined;
  if (columns === undefined && table.recordLength !== length) {
    throw new Error(`Fichier ${name} : longueur d'enregistrement ${length} déclarée, ${table.recordLength} dans tables.json (vérification de niveau CPF4131 non simulée)`);
  }
  const display = s.displays.get(name);
  if (display) throw new Error(`Fichier ${name} : le nom ${name} est déjà utilisé par le fichier écran ${display.file}`);
  const other = s.files.get(name);
  if (other) throw new Error(`Fichier ${name} : le nom ${name} est déjà utilisé par le fichier ${other.file.name}`);
  const zones = node.keyLength === undefined ? [] : keyZones(node.keyLength);
  const loc = node.keyLoc ?? 1;
  const image = (row: any): string => columns ? encodeRow(columns, row) : String(row.RECORD);
  const virtualKeys = Object.fromEntries(zones.map((zone, i) => [zone, (row: any) => image(row)[loc - 1 + i]]));
  const own = columns ? columns.map(c => ({ name: c.name, type: c.type })) : [{ name: 'RECORD', type: CHAR(length) }];
  const fields = [...own, ...zones.map(zone => ({ name: zone, type: CHAR(1) }))];
  table.locks ??= new WeakMap();
  const file = new NativeFile(name, name, fields, zones, () => table.data,
    { rowsDeleted: () => table.deletedRows === true, revision: () => table.revision ?? 0, updatable: node.usage.update || node.usage.delete,
      uniqueKeys: table.unique && zones.length > 0 ? zones : undefined, locks: table.locks as WeakMap<object, NativeFile>,
      changed: () => { table.revision = (table.revision ?? 0) + 1; }, virtualKeys,
      beforeChange: participationHook(s, table, () => state) });
  const state: FileState = { file, open: !node.usropn, eof: false, found: false, equal: false, usage: node.usage, table, variables: new Map(),
    realFormat: name, name, status: 0, infds: node.infds, local, record: { length, keyLoc: loc, keyLength: node.keyLength ?? 0, columns } };
  if (node.commit) state.commit = node.commit;
  if (!node.usropn) openCommit(s, state);
  s.files.set(name, state);
}

const TYPED = ['char', 'packed', 'zoned', 'int', 'uns'];

// Table typée lue à plat : colonnes dans l'ordre du schema, types à encodage connu ; DISK(n) = somme des tailles
function typedColumns(table: TableDefinition, tableName: string, name: string, length: number): RecordColumn[] {
  let offset = 0;
  const columns = tableFields(table, tableName).map(field => {
    if (!TYPED.includes(field.type.typeName)) {
      throw new NotSupportedError(`Fichier ${name} : colonne ${field.name} de type ${field.type.typeName.toUpperCase()} : tampon DB2 non simulé pour une lecture à plat (types permis : ${TYPED.join(', ')})`);
    }
    const size = byteSize(field.type);
    const column = { name: field.name, type: field.type, offset, size };
    offset += size;
    return column;
  });
  if (offset !== length) {
    throw new Error(`Fichier ${name} : longueur d'enregistrement ${length} déclarée, ${offset} calculée (${columns.map(c => `${c.name} ${c.size}`).join(' + ')}) (vérification de niveau CPF4131 non simulée)`);
  }
  return columns;
}
