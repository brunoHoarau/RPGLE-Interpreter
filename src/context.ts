// Définit la structure du contexte fourni par l'utilisateur
import { DisplayFileDefinition, normalizeDisplays } from './screens/definition';
import { loadDdsFiles } from './dds/load';

export interface ColumnDefinition {
  name: string;
  type: string; // 'INT', 'CHAR(50)', 'DECIMAL(9,2)', etc.
}

export interface TableDefinition {
  columns: ColumnDefinition[];
  data: any[];
  recordLength?: number;  // Fichier plat décrit par programme (DISK(n)) : longueur de l'enregistrement ; une seule zone RECORD char(n)
  members?: { [member: string]: any[] };  // Membres (EXTMBR) : lignes de chacun, premier membre = data (celui que voit le SQL)
  keys?: string[];   // Clés du fichier logique/physique, en majuscules
  pfile?: string;    // Fichier logique : nom du fichier physique dont il partage zones, données, verrous (columns et data absents)
  descend?: string[]; // Zones clés triées en ordre décroissant (DESCEND de DDS), en majuscules
  format?: string;   // Nom du format d'enregistrement, en majuscules
  unique?: boolean;  // Clé unique : un WRITE avec une clé déjà présente est refusé
  deletedRows?: boolean; // Positionné par un DELETE SQL : les numéros d'enregistrement ne sont plus fiables
  revision?: number;     // Incrémenté par chaque INSERT, UPDATE ou DELETE (SQL ou natif : cache des fichiers natifs)
  locks?: WeakMap<object, unknown>; // Enregistrements verrouillés par une lecture native en mise à jour (créé à la première ouverture)
}

// Bouchon d'un programme ou d'une procédure externe (context/programs.json).
// Le premier cas dont toutes les conditions "when" correspondent est appliqué.
export interface MockCase {
  when?: { [parameter: string]: any };  // Valeurs attendues des paramètres
  set?: { [parameter: string]: any };   // Paramètres renvoyés à l'appelant
  return?: any;                         // Valeur de retour (EXTPROC avec type de retour)
  error?: string;                       // Simule un échec du programme appelé
}

export interface ProgramMock {
  calls: MockCase[];
}

// Bouchon de procédure du programme : reçoit les paramètres passés (nom en majuscules -> valeur) ;
// peut modifier un paramètre passé par référence ; renvoie la valeur de retour de la procédure
export type ProcedureStub = (params: { [name: string]: any }) => any;

export interface ExecutionContext {
  tables: { [tableName: string]: TableDefinition };
  programs: { [programName: string]: ProgramMock };
  displays: { [fileName: string]: DisplayFileDefinition };   // Fichiers écran (displays.json et *.dspf)
  messageFiles?: { [file: string]: { [messageId: string]: string } };   // Fichiers de messages (messages.json) pour %MSG : texte de chaque message (&1 = texte de remplacement)
  dataAreas?: { [name: string]: string | number };   // Data areas (dataareas.json), nom en majuscules sans bibliothèque ; modifiées en place par OUT
  dataAreaLocks?: { [name: string]: string };   // Data areas déjà verrouillées par un autre job (nom -> job) : IN *LOCK en erreur 431 (tests)
  procedureStubs?: { [procedureName: string]: ProcedureStub };   // Bouchons de procédures du programme (tests)
  warnings?: string[];   // Avertissements du chargement (présent seulement s'il y en a)
}

// Charge le contexte d'exécution (données simulées) depuis un dossier : tables.json, programs.json, displays.json.
// Un dossier ou un fichier absent donne un contexte vide ; un fichier invalide est une erreur.
export function loadContextFromFolder(folderPath: string): ExecutionContext {
  const context = emptyContext();

  const tables = readJson(folderPath, 'tables.json');
  if (tables !== undefined) context.tables = normalizeTables(tables.content, tables.path);

  const programs = readJson(folderPath, 'programs.json');
  if (programs !== undefined) context.programs = normalizePrograms(programs.content, programs.path);

  const displays = readJson(folderPath, 'displays.json');
  if (displays !== undefined) context.displays = normalizeDisplays(displays.content, displays.path);

  const messages = readJson(folderPath, 'messages.json');
  if (messages !== undefined) context.messageFiles = normalizeMessageFiles(messages.content, messages.path);

  const dataAreas = readJson(folderPath, 'dataareas.json');
  if (dataAreas !== undefined) context.dataAreas = normalizeDataAreas(dataAreas.content, dataAreas.path);

  const dds = loadDdsFiles(folderPath, context.tables, context.displays);
  context.displays = { ...dds.displays, ...context.displays };
  if (dds.warnings.length > 0) context.warnings = dds.warnings;

  return context;
}

function readJson(folderPath: string, fileName: string): { path: string; content: any } | undefined {
  const fs = require('fs');
  const path = require('path');
  const filePath = path.join(folderPath, fileName);
  if (!fs.existsSync(filePath)) return undefined;
  try {
    return { path: filePath, content: JSON.parse(fs.readFileSync(filePath, 'utf8')) };
  } catch (err: any) {
    throw new Error(`Fichier ${filePath} invalide : ${err.message}`);
  }
}

// Les noms de programme sont indexés en majuscules, comme sur IBM i
function normalizePrograms(raw: any, sourcePath: string): { [name: string]: ProgramMock } {
  const result: { [name: string]: ProgramMock } = {};
  for (const name in raw) {
    const mock = raw[name];
    if (!mock || !Array.isArray(mock.calls)) {
      throw new Error(`Bouchon '${name}' de ${sourcePath} : une liste "calls" est attendue`);
    }
    result[name.toUpperCase()] = { calls: mock.calls };
  }
  return result;
}

// Fichiers de messages : { "FICHIER": { "ABC0001": "texte &1" } } ; noms de fichier et de message en majuscules, bibliothèque ignorée
function normalizeMessageFiles(raw: any, sourcePath: string): { [file: string]: { [messageId: string]: string } } {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new Error(`Fichier ${sourcePath} : un objet { "FICHIER": { "IDMSG": "texte" } } est attendu`);
  const result: { [file: string]: { [messageId: string]: string } } = {};
  for (const [file, messages] of Object.entries(raw)) {
    if (typeof messages !== 'object' || messages === null || Array.isArray(messages)) throw new Error(`Fichier de messages '${file}' de ${sourcePath} : un objet { "IDMSG": "texte" } est attendu`);
    const key = file.slice(file.lastIndexOf('/') + 1).toUpperCase();
    const target = (result[key] ??= {});
    for (const [id, text] of Object.entries(messages)) {
      if (typeof text !== 'string') throw new Error(`Message '${id}' de ${file} (${sourcePath}) : un texte est attendu`);
      target[id.toUpperCase()] = text;
    }
  }
  return result;
}

// Data areas : { "NOM": "texte" | nombre } ; noms en majuscules, bibliothèque ignorée
function normalizeDataAreas(raw: any, sourcePath: string): { [name: string]: string | number } {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new Error(`Fichier ${sourcePath} : un objet { "NOM": valeur } est attendu`);
  const result: { [name: string]: string | number } = {};
  for (const [name, value] of Object.entries(raw)) {
    if (typeof value !== 'string' && typeof value !== 'number') throw new Error(`Data area '${name}' de ${sourcePath} : un texte ou un nombre est attendu`);
    const key = name.slice(name.lastIndexOf('/') + 1).toUpperCase();
    if (key in result) throw new Error(`Data area '${key}' de ${sourcePath} : définie deux fois`);
    result[key] = value;
  }
  return result;
}

// Fichier plat { recordLength, rows } : lignes en texte de recordLength caractères, une zone RECORD
function flatTable(table: any, tableName: string, sourcePath: string): TableDefinition {
  const where = `Table '${tableName}' de ${sourcePath}`;
  if (table.rows === undefined) throw new Error(`${where} : "recordLength" exige "rows"`);
  if (table.recordLength === undefined) throw new Error(`${where} : "rows" exige "recordLength"`);
  for (const other of ['schema', 'data', 'members']) {
    if (table[other] !== undefined) throw new Error(`${where} : un fichier plat ("recordLength") exclut "${other}"`);
  }
  const length = table.recordLength;
  if (!Number.isInteger(length) || length < 1 || length > 32766) throw new Error(`${where} : "recordLength" doit être un entier compris entre 1 et 32766`);
  if (!Array.isArray(table.rows)) throw new Error(`${where} : "rows" doit être un tableau de textes`);
  const data = table.rows.map((row: any, i: number) => {
    if (typeof row !== 'string') throw new Error(`${where} : ligne ${i + 1} : un texte est attendu`);
    if (row.length !== length) throw new Error(`${where} : ligne ${i + 1} : ${row.length} caractères, ${length} attendus`);
    return { RECORD: row };
  });
  const definition: TableDefinition = { columns: [{ name: 'RECORD', type: `char(${length})` }], data, recordLength: length };
  if (table.unique !== undefined) {
    if (typeof table.unique !== 'boolean') throw new Error(`${where} : "unique" doit être vrai ou faux`);
    definition.unique = table.unique;
  }
  return definition;
}

// "members" : { nom: lignes } ; exclut "data" ; noms en majuscules, distincts ; le premier membre sert de table au SQL
function membersOf(table: any, tableName: string, sourcePath: string): { [member: string]: any[] } | undefined {
  if (table.members === undefined) return undefined;
  const where = `Table '${tableName}' de ${sourcePath}`;
  if (table.data !== undefined) throw new Error(`${where} : "members" exclut "data" (le premier membre tient lieu de table)`);
  if (typeof table.members !== 'object' || table.members === null || Array.isArray(table.members) || Object.keys(table.members).length === 0) {
    throw new Error(`${where} : "members" doit déclarer au moins un membre ({ "NOM": [lignes] })`);
  }
  const result: { [member: string]: any[] } = {};
  for (const [name, rows] of Object.entries(table.members)) {
    const key = name.toUpperCase();
    if (!Array.isArray(rows)) throw new Error(`${where} : le membre ${key} doit être un tableau de lignes`);
    if (key in result) throw new Error(`${where} : membre ${key} en double`);
    result[key] = rows;
  }
  return result;
}

// Normalise le format des tables : tableau de lignes, ou { schema, data }
function normalizeTables(raw: any, sourcePath: string): { [name: string]: TableDefinition } {
  const result: { [name: string]: TableDefinition } = {};
  const logical: { [name: string]: any } = {};

  for (const tableName in raw) {
    const table = raw[tableName];

    if (table && table.pfile !== undefined) {
      logical[tableName.toUpperCase()] = table;
    } else if (table && (table.recordLength !== undefined || table.rows !== undefined)) {
      result[tableName.toUpperCase()] = flatTable(table, tableName, sourcePath);
    } else if (table && table.schema && (Array.isArray(table.data) || table.members !== undefined)) {
      const columns: ColumnDefinition[] = [];
      for (const colName in table.schema) {
        // Le type reste un texte : il n'est validé qu'à la déclaration DCL-F
        columns.push({ name: colName.toUpperCase(), type: table.schema[colName] });
      }
      const members = membersOf(table, tableName, sourcePath);
      const definition: TableDefinition = { columns, data: members ? Object.values(members)[0] : table.data };
      if (members) definition.members = members;
      if (table.keys !== undefined) {
        if (!Array.isArray(table.keys) || !table.keys.every((k: any) => typeof k === 'string')) {
          throw new Error(`Table '${tableName}' de ${sourcePath} : "keys" doit être une liste de noms de colonnes`);
        }
        definition.keys = table.keys.map((key: any) => String(key).toUpperCase());
        for (const key of definition.keys!) {
          if (!columns.some(c => c.name === key)) {
            throw new Error(`Table '${tableName}' de ${sourcePath} : clé '${key}' absente du schéma`);
          }
        }
      }
      if (table.format !== undefined) {
        if (typeof table.format !== 'string' || table.format.trim() === '') {
          throw new Error(`Table '${tableName}' de ${sourcePath} : "format" doit être un nom`);
        }
        definition.format = table.format.toUpperCase();
      }
      if (table.unique !== undefined) {
        if (typeof table.unique !== 'boolean') {
          throw new Error(`Table '${tableName}' de ${sourcePath} : "unique" doit être vrai ou faux`);
        }
        definition.unique = table.unique;
      }
      result[tableName.toUpperCase()] = definition;
    } else if (Array.isArray(table)) {
      const columns: ColumnDefinition[] = table.length > 0
        ? Object.keys(table[0]).map(key => ({ name: key.toUpperCase(), type: 'AUTO' }))
        : [];
      result[tableName.toUpperCase()] = { columns, data: table };
    } else {
      throw new Error(`Table '${tableName}' de ${sourcePath} : un tableau de lignes ou { "schema", "data" } est attendu`);
    }
  }

  for (const name in logical) result[name] = logicalTable(name, logical[name], result, sourcePath);
  return result;
}

// Fichier logique : { pfile, keys, format?, unique?, descend? } ; zones et lignes viennent du fichier physique
// (accès par getters : un DELETE SQL remplace le tableau de lignes du physique)
function logicalTable(name: string, raw: any, tables: { [name: string]: TableDefinition }, sourcePath: string): TableDefinition {
  const where = `Fichier logique '${name}' de ${sourcePath}`;
  if (raw.schema !== undefined || raw.data !== undefined) throw new Error(`${where} : pfile exclut "schema" et "data"`);
  const pfile = String(raw.pfile).toUpperCase();
  const physical = tables[pfile];
  if (!physical) {
    throw new Error(`${where} : le fichier physique ${pfile} est absent de tables.json ou n'est pas un fichier physique (un fichier logique ne peut pas reposer sur un autre)`);
  }
  const names = (value: any, what: string): string[] => {
    if (!Array.isArray(value) || !value.every((k: any) => typeof k === 'string')) throw new Error(`${where} : "${what}" doit être une liste de noms de zones`);
    return value.map((k: string) => k.toUpperCase());
  };
  const keys = names(raw.keys, 'keys');
  if (keys.length === 0) throw new Error(`${where} : "keys" ne peut pas être vide`);
  for (const key of keys) if (!physical.columns.some(c => c.name === key)) throw new Error(`${where} : clé '${key}' absente de ${pfile}`);
  const view: any = { pfile, keys };
  if (raw.descend !== undefined) {
    view.descend = names(raw.descend, 'descend');
    for (const d of view.descend) if (!keys.includes(d)) throw new Error(`${where} : zone '${d}' de "descend" absente de "keys"`);
  }
  if (raw.format !== undefined) {
    if (typeof raw.format !== 'string' || raw.format.trim() === '') throw new Error(`${where} : "format" doit être un nom`);
    view.format = raw.format.toUpperCase();
  }
  if (raw.unique !== undefined) {
    if (typeof raw.unique !== 'boolean') throw new Error(`${where} : "unique" doit être vrai ou faux`);
    view.unique = raw.unique;
  }
  for (const key of ['columns', 'data', 'locks', 'revision', 'deletedRows']) {
    Object.defineProperty(view, key, { get: () => (physical as any)[key], set: v => { (physical as any)[key] = v; }, enumerable: true });
  }
  return view;
}

// Contexte vide par défaut
export function emptyContext(): ExecutionContext {
  return { tables: {}, programs: {}, displays: {} };
}