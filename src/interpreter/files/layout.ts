import { DataTypeNode, DsLike } from '../../types';
import { parseFieldType } from '../../files';
import { TableDefinition } from '../../context';
import { DsOrigin } from '../../ds-shape';
import { NotSupportedError } from '../../errors';
import { InterpreterState } from '../state';

// Zones d'un format ou d'une table : noms (en majuscules, après PREFIX pour un fichier déclaré) et types
export interface FieldLayout {
  name: string;
  type: DataTypeNode;
}

export interface FormatLayout {
  fields: FieldLayout[];
  origin: DsOrigin;
}

const logicalViews = new WeakMap<TableDefinition, TableDefinition>();

// Fichier logique (pfile) : vue partageant zones, lignes, verrous et révision du fichier physique ;
// clés, format, unicité et ordre (descend) lui sont propres. La vue est unique par table (comparaison d'identité).
function logicalView(s: InterpreterState, def: TableDefinition, name: string): TableDefinition {
  let view = logicalViews.get(def);
  if (view) return view;
  const physical = findTable(s, def.pfile!.toUpperCase());
  if (physical.pfile) throw new Error(`Fichier logique ${name} : ${def.pfile} est lui-même un fichier logique`);
  view = { ...def } as TableDefinition;
  for (const key of ['columns', 'data', 'members', 'locks', 'revision', 'deletedRows'] as const) {
    Object.defineProperty(view, key, { get: () => physical[key], set: v => { (physical as any)[key] = v; }, enumerable: true });
  }
  logicalViews.set(def, view);
  return view;
}

export function findTable(s: InterpreterState, tableName: string): TableDefinition {
  const key = Object.keys(s.context.tables).find(n => n.toUpperCase() === tableName);
  if (key === undefined) throw new Error(`Fichier ${tableName} absent de context/tables.json`);
  const def = s.context.tables[key];
  return def.pfile ? logicalView(s, def, tableName) : def;
}

// Zones d'une table décrite dans tables.json (types lus comme pour DCL-F)
export function tableFields(table: TableDefinition, tableName: string): FieldLayout[] {
  if (table.columns.some(c => c.type === 'AUTO')) {
    throw new Error(`Fichier ${tableName} : décrivez ses zones dans "schema" de context/tables.json`);
  }
  return table.columns.map(col => {
    const type = parseFieldType(col.type);
    if (!type) throw new Error(`Fichier ${tableName} : type '${col.type}' de la zone ${col.name} inconnu`);
    return { name: col.name.toUpperCase(), type };
  });
}

// Pour un fichier physique ou logique, *ALL, *INPUT et *OUTPUT donnent toutes les zones ; *KEY les zones de clé dans l'ordre de la clé
function select(fields: FieldLayout[], keys: string[], usage: DsLike['usage'], what: string, keyed: string): FieldLayout[] {
  if (usage !== 'key') return fields;
  if (keys.length === 0) throw new Error(`${what} : type d'extraction *KEY impossible, ${keyed}`);
  return keys.map(key => fields.find(f => f.name === key.toUpperCase())!);
}

// LIKEREC(format {: usage}) : zones du format d'un DCL-F du programme, sous leurs noms de programme (PREFIX)
export function formatLayout(s: InterpreterState, format: string, usage: DsLike['usage']): FormatLayout {
  if (s.displays.has(format)) throw new NotSupportedError(`LIKEREC(${format}) : ${format} est un format de fichier écran`);
  const state = s.files.get(format);
  // Qualifié : fichier.format, le préfixe pouvant être un paramètre fichier (alias du fichier de l'appelant)
  const named = state && (state.qualified || state.template) && format.includes('.') ? format.split('.')[1] : format;
  if (!state || named !== state.file.format) {
    throw new Error(`LIKEREC(${format}) : ${format} n'est pas le format d'un fichier déclaré par DCL-F`);
  }
  const program = (zone: string) => state.variables.get(zone) ?? zone;
  const fields = state.file.fields.map(f => ({ name: program(f.name), type: f.type }));
  const keys = state.file.keys.map(program);
  return {
    fields: select(fields, keys, usage, `LIKEREC(${format})`, `le fichier ${state.file.name} n'est pas déclaré KEYED`),
    origin: { table: state.file.name, format, usage, via: 'likerec' },
  };
}

// EXTNAME(table {: format} {: usage}) : zones de la table de tables.json, sans PREFIX
export function tableLayout(s: InterpreterState, tableName: string, format: string | undefined, usage: DsLike['usage']): FormatLayout {
  const displays = Object.keys(s.context.displays ?? {});
  if (displays.includes(tableName.toUpperCase())) {
    throw new NotSupportedError(`EXTNAME('${tableName}') : ${tableName.toUpperCase()} est un fichier écran`);
  }
  const table = findTable(s, tableName);
  const real = (table.format ?? tableName + 'F').toUpperCase();
  if (format !== undefined && format !== real) {
    throw new Error(`EXTNAME('${tableName}') : le format ${format} n'est pas celui de la table (${real})`);
  }
  const fields = tableFields(table, tableName);
  return {
    fields: select(fields, table.keys ?? [], usage, `EXTNAME('${tableName}')`, `la table ${tableName} n'a pas de "keys" dans context/tables.json`),
    origin: { table: tableName, format: real, usage, via: 'extname' },
  };
}
