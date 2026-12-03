// Curseurs SQL embarqués : DECLARE (lu à la compilation), OPEN (résultat figé), FETCH NEXT, CLOSE.
import type { TableDefinition } from '../context';
import { NotSupportedError } from '../errors';
import { planSelect, selectedColumns } from './select';
import { HOST_NAME, findTopLevelWord, splitTopLevel } from './text';
import type { HostVariables, SQLResult } from './types';
import { SqlError, SqlProgramError } from './types';

interface CursorState { columns: string[]; rows: any[][]; position: number }   // position : rang de la dernière ligne lue (-1 avant la première)

const ok = (rowCount = 0): SQLResult => ({ rows: [], rowCount, sqlCode: 0, sqlState: '00000' });
const SCROLL_WORDS = ['PRIOR', 'FIRST', 'LAST', 'ABSOLUTE', 'RELATIVE', 'CURRENT', 'BEFORE', 'AFTER'];

export class Cursors {
  private declared = new Map<string, string>();      // nom en majuscules -> SELECT
  private open = new Map<string, CursorState>();

  // DECLARE c [WITH HOLD] CURSOR FOR select : instruction non exécutable, enregistrée avant l'exécution du programme
  declare(sql: string): void {
    const head = /^DECLARE\s+(\w+)\s+(.*)$/i.exec(sql.trim());
    if (!head) throw new NotSupportedError(`Instruction SQL '${sql.trim()}'`);
    const name = head[1].toUpperCase();
    const cursorAt = findTopLevelWord(head[2], 'CURSOR');
    if (cursorAt < 0) throw new NotSupportedError(`DECLARE ${name} sans CURSOR`);
    const before = head[2].slice(0, cursorAt).trim();
    if (before !== '') throw new NotSupportedError(`DECLARE ${name} ${before.toUpperCase()} CURSOR (curseur défilable ou sensible)`);
    let rest = head[2].slice(cursorAt + 6).trim();
    rest = rest.replace(/^WITH\s+HOLD\s+/i, '');
    const select = /^FOR\s+(SELECT\s.*)$/i.exec(rest)?.[1];
    if (select === undefined) throw new NotSupportedError(`DECLARE ${name} CURSOR '${rest}' (seul FOR SELECT est géré)`);
    // OPTIMIZE FOR n ROWS et WITH isolation (fin du SELECT) n'ont pas d'effet : on contrôle ce qui précède (FOR READ ONLY / FOR UPDATE)
    const probe = select.replace(/\s+WITH\s+(NC|UR|CS|RS|RR)\s*$/i, '').replace(/\s+OPTIMIZE\s+FOR\s+\d+\s+ROWS?\s*$/i, '');
    const forAt = findTopLevelWord(probe, 'FOR');
    if (forAt >= 0 && !/^FOR\s+(READ|FETCH)\s+ONLY$/i.test(probe.slice(forAt).trim())) {
      throw new NotSupportedError(/^FOR\s+UPDATE\b/i.test(probe.slice(forAt).trim()) ? `DECLARE ${name} ... FOR UPDATE (mise à jour positionnée)` : `DECLARE ${name} : clause '${probe.slice(forAt).trim()}'`);
    }
    if (findTopLevelWord(select, 'INTO') >= 0) throw new SqlProgramError(`Curseur ${name} : INTO interdit dans le SELECT d'un curseur`);
    if (this.declared.has(name)) throw new SqlProgramError(`Curseur ${name} déclaré deux fois`);
    this.declared.set(name, select);
  }

  selectOf(name: string): string | undefined {
    return this.declared.get(name.toUpperCase());
  }

  execute(verb: string, sql: string, tables: { [name: string]: TableDefinition }, hostVars: HostVariables): SQLResult {
    if (verb === 'OPEN') return this.doOpen(sql, tables, hostVars);
    if (verb === 'CLOSE') return this.doClose(sql);
    return this.doFetch(sql, hostVars);
  }

  private known(name: string): string {
    const upper = name.toUpperCase();
    if (!this.declared.has(upper)) throw new SqlProgramError(`Curseur ${upper} non déclaré (DECLARE ${upper} CURSOR FOR …)`);
    return upper;
  }

  private doOpen(sql: string, tables: { [name: string]: TableDefinition }, hostVars: HostVariables): SQLResult {
    const m = /^OPEN\s+(\w+)$/i.exec(sql);
    if (!m) throw new NotSupportedError(`Instruction SQL '${sql}' (OPEN … USING non géré)`);
    const name = this.known(m[1]);
    if (this.open.has(name)) throw new SqlError(`Curseur ${name} déjà ouvert`, -502, '24502');
    // Les variables hôtes sont lues maintenant ; le résultat est figé : les modifications de la table ne sont pas vues
    const plan = planSelect(tables, this.declared.get(name)!, hostVars);
    const columns = selectedColumns(plan);
    const rows = plan.rows.map(row => columns.map(column => {
      const key = column in row ? column : Object.keys(row).find(k => k.toUpperCase() === column);
      return key === undefined ? undefined : row[key];
    }));
    this.open.set(name, { columns, rows, position: -1 });
    return ok();
  }

  private doClose(sql: string): SQLResult {
    const m = /^CLOSE\s+(\w+)$/i.exec(sql);
    if (!m) throw new NotSupportedError(`Instruction SQL '${sql}'`);
    const name = this.known(m[1]);
    if (!this.open.delete(name)) throw new SqlError(`Curseur ${name} non ouvert`, -501, '24501');
    return ok();
  }

  private doFetch(sql: string, hostVars: HostVariables): SQLResult {
    let rest = sql.replace(/^FETCH\s+/i, '');
    const first = /^(\w+)/.exec(rest)?.[1]?.toUpperCase() ?? '';
    if (SCROLL_WORDS.includes(first)) throw new NotSupportedError(`FETCH ${first} (curseur défilable)`);
    rest = rest.replace(/^NEXT\s+/i, '').replace(/^FROM\s+/i, '');
    const m = /^(\w+)\s+INTO\s+(.+)$/i.exec(rest);
    if (!m) throw new NotSupportedError(`FETCH '${rest}' (seul FETCH [NEXT] [FROM] curseur INTO :variables est géré)`);
    const name = this.known(m[1]);
    const targets = splitTopLevel(m[2], ',').map(v => v.trim());
    for (const target of targets) {
      if (!target.startsWith(':') || !HOST_NAME.test(target.slice(1))) throw new NotSupportedError(`INTO '${target}'`);
    }
    const state = this.open.get(name);
    if (!state) throw new SqlError(`Curseur ${name} non ouvert`, -501, '24501');
    if (state.position + 1 >= state.rows.length) {
      state.position = state.rows.length;   // après la dernière ligne : les FETCH suivants restent à 100
      return { rows: [], rowCount: 0, sqlCode: 100, sqlState: '02000' };
    }
    // Une seule cible qui est une structure de données : ses sous-zones, dans l'ordre, reçoivent les colonnes
    const dsFields = targets.length === 1 ? hostVars.fields?.(targets[0].slice(1).toLowerCase()) : undefined;
    const names = dsFields ? dsFields.map(f => `${targets[0].slice(1).toLowerCase()}.${f.toLowerCase()}`) : targets.map(t => t.slice(1).toLowerCase());
    if (names.length !== state.columns.length) {
      throw new SqlError(`FETCH : ${state.columns.length} colonne(s) pour ${names.length} variable(s) hôte(s)`, -313, '07001');
    }
    const row = state.rows[state.position + 1];
    const nullAt = row.findIndex(v => v === null || v === undefined);
    if (nullAt >= 0) throw new SqlError(`Valeur NULL de ${state.columns[nullAt]} sans variable indicatrice`, -305, '22002');
    state.position += 1;
    names.forEach((target, i) => hostVars.set(target, row[i]));
    return ok(1);
  }
}
