// Journal de transaction (contrôle d'engagement) : copie des lignes des tables à leur première modification,
// restaurée par ROLBK, abandonnée par COMMIT. Un journal par contexte d'exécution : un programme appelé
// partage la transaction de son appelant (même groupe d'activation, équivalent *ACTGRPDFN).
import { ExecutionContext, TableDefinition } from './context';

interface Saved { array: any[]; rows: { row: any; copy: any }[] }
interface Entry { table: TableDefinition; data: Saved; members: Map<string, Saved> }

export class Journal {
  enabled = true;   // option commitmentControl de l'interpréteur
  entries = new Map<TableDefinition, Entry>();
}

const journals = new WeakMap<ExecutionContext, Journal>();

export function journalOf(context: ExecutionContext): Journal {
  let journal = journals.get(context);
  if (!journal) journals.set(context, journal = new Journal());
  return journal;
}

// Fichier logique : la transaction porte sur la table physique qui détient les lignes
function physicalTable(context: ExecutionContext, table: TableDefinition): TableDefinition {
  if (!table.pfile) return table;
  const key = Object.keys(context.tables).find(name => name.toUpperCase() === table.pfile!.toUpperCase());
  return key === undefined ? table : context.tables[key];
}

const save = (array: any[]): Saved => ({ array, rows: array.map(row => ({ row, copy: { ...row } })) });

function restore(saved: Saved): void {
  saved.array.length = 0;
  for (const { row, copy } of saved.rows) {
    for (const key of Object.keys(row)) delete row[key];
    Object.assign(row, copy);
    saved.array.push(row);
  }
}

// À appeler avant toute modification des lignes d'une table soumise à l'engagement
export function recordTable(context: ExecutionContext, table: TableDefinition): void {
  const journal = journalOf(context);
  if (!journal.enabled) return;
  const physical = physicalTable(context, table);
  if (journal.entries.has(physical)) return;
  const members = new Map<string, Saved>();
  for (const [name, rows] of Object.entries(physical.members ?? {})) members.set(name, save(rows));
  journal.entries.set(physical, { table: physical, data: save(physical.data), members });
}

// SQL INSERT / UPDATE / DELETE : table visée par l'instruction
export function recordSqlTarget(context: ExecutionContext, sql: string): void {
  const match = /^(?:INSERT\s+INTO|UPDATE|DELETE\s+FROM)\s+(\w+)/i.exec(sql);
  if (!match) return;
  const key = Object.keys(context.tables).find(name => name.toUpperCase() === match[1].toUpperCase());
  if (key !== undefined) recordTable(context, context.tables[key]);
}

export function commitJournal(context: ExecutionContext): void {
  journalOf(context).entries.clear();
}

// Restaure les lignes en place (mêmes tableaux, mêmes objets ligne) ; deletedRows reste positionné
export function rollbackJournal(context: ExecutionContext): void {
  const journal = journalOf(context);
  for (const { table, data, members } of journal.entries.values()) {
    restore(data);
    table.data = data.array;
    for (const [name, saved] of members) {
      restore(saved);
      table.members![name] = saved.array;
    }
    table.revision = (table.revision ?? 0) + 1;
  }
  journal.entries.clear();
}
