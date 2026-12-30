import { recordSqlTarget } from '../commitment';
// Moteur SQL embarqué : simule les instructions SQL du programme sur les tables de context/tables.json.
// L'analyse et l'exécution des instructions sont dans les fichiers voisins.
import { ExecutionContext, TableDefinition } from '../context';
import { NotSupportedError } from '../errors';
import { HostVariables, SQLResult, SqlError, SqlProgramError } from './types';
import { Cursors } from './cursor';
import { normalizeWhitespace } from './text';
import { executeSelect } from './select';
import { executeInsert, executeUpdate, executeDelete } from './modify';

export class SQLEngine {
  private tables: { [name: string]: TableDefinition };
  private context: ExecutionContext;
  private cursors = new Cursors();
  options: { commitNone?: true } = {};   // SET OPTION du module : COMMIT = *NONE, les modifications ne sont pas journalisées

  constructor(context: ExecutionContext) {
    this.tables = context.tables;
    this.context = context;
  }

  // DECLARE CURSOR : instructions non exécutables, enregistrées par l'interpréteur au démarrage du programme (curseurs précédents oubliés)
  declareCursors(sqls: string[], options: { commitNone?: true } = {}): void {
    this.options = options;
    this.cursors = new Cursors();
    for (const sql of sqls) this.cursors.declare(normalizeWhitespace(sql));
  }

  // SELECT d'un curseur déclaré (pour contrôler ses variables hôtes avant l'OPEN)
  cursorSelect(name: string): string | undefined {
    return this.cursors.selectOf(name);
  }

  private record(sql: string): void {
    if (!this.options.commitNone) recordSqlTarget(this.context, sql);
  }

  // Point d'entrée principal
  execute(sql: string, hostVariables: HostVariables): SQLResult {
    // Un commentaire SQL ne serait pas interprété : refusé plutôt que mal compris
    if (sql.split(/('(?:[^']|'')*')/).some((part, i) => i % 2 === 0 && /--|\/\*/.test(part))) {
      throw new NotSupportedError('Commentaire dans une instruction SQL');
    }
    const normalized = normalizeWhitespace(sql);
    const verb = normalized.startsWith('(') ? 'SELECT' : (normalized.match(/^\w+/)?.[0] ?? '').toUpperCase();   // « (select …) union … » est un SELECT

    try {
      switch (verb) {
        case 'SELECT': case 'WITH': return executeSelect(this.tables, normalized, hostVariables);
        case 'INSERT': this.record(normalized); return executeInsert(this.tables, normalized, hostVariables);
        case 'UPDATE': this.record(normalized); return executeUpdate(this.tables, normalized, hostVariables);
        case 'DELETE': this.record(normalized); return executeDelete(this.tables, normalized, hostVariables);
        case 'OPEN': case 'FETCH': case 'CLOSE': return this.cursors.execute(verb, normalized, this.tables, hostVariables);
      }
      // DECLARE (traité à la compilation), SET, VALUES, COMMIT, CALL, WITH... : le programme s'arrête
      throw new NotSupportedError(`Instruction SQL ${verb || normalized}`);
    } catch (error: any) {
      // Un refus « pas encore supporté » arrête le programme, il n'est pas une erreur SQL
      if (error instanceof NotSupportedError || error instanceof SqlProgramError) throw error;
      return {
        rows: [],
        rowCount: 0,
        sqlCode: error instanceof SqlError ? error.sqlCode : -1,
        sqlState: error instanceof SqlError ? error.sqlState : 'HY000',
        message: error.message,
      };
    }
  }
}
