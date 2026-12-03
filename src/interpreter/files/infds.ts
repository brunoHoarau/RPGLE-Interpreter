import { FileOperationNode } from '../../types';
import { currentMemberName } from './members';
import { InterpreterState, FileState, DisplayState } from '../state';

const OPCODES: Record<string, string> = {
  read: 'READ', readc: 'READC', readp: 'READP', reade: 'READE', readpe: 'REDPE', chain: 'CHAIN', setll: 'SETLL', setgt: 'SETGT',
  open: 'OPEN', close: 'CLOSE', write: 'WRITE', update: 'UPDAT', delete: 'DELET', unlock: 'UNLCK',
};

// Statut de la dernière opération (table des codes « normaux ») : erreur d'abord, puis 00011 fin de fichier en lecture,
// 00012 introuvable (CHAIN, SETLL, SETGT)
function statusAfter(node: FileOperationNode, state: FileState, errorStatus: number | undefined): number {
  if (errorStatus !== undefined) return errorStatus;
  switch (node.operation) {
    case 'read': case 'readp': case 'reade': case 'readpe': return state.eof ? 11 : 0;
    case 'chain': case 'setll': case 'setgt': return state.found ? 0 : 12;
    default: return 0;
  }
}

interface InfdsSource {
  name: string; infds?: string; status: number; open: boolean; eof: boolean; format: string; aid?: string; rrn?: number; member?: string; cursor?: { row: number; col: number }; subfileCount?: number;
}

function writeInfds(s: InterpreterState, source: InfdsSource, opcode: string, routineLetter: string): void {
  if (!source.infds) return;
  const fields = s.infdsFields.get(source.infds);
  if (!fields) return;
  const values: Record<string, any> = {
    file: source.name.slice(0, 8),
    status: source.status,
    opcode: opcode.padEnd(5) + routineLetter,
    routine: (s.routines[s.routines.length - 1] ?? '*DETC').slice(0, 8),
    record: source.format.slice(0, 8),
    open: source.open,
    eof: source.eof,
    aid: source.aid,
    rrn: source.rrn,
    member: source.member,
    sflCount: source.subfileCount,
    cursor: source.cursor ? String.fromCharCode(source.cursor.row, source.cursor.col) : undefined,
  };
  for (const field of fields) {
    if (field.special === 'cursor' && values.cursor === undefined) {
      // Pas de position : seule une lecture (EXFMT, READ) l'exige ; les autres opérations laissent la zone telle quelle
      if (opcode === 'EXFMT' || opcode === 'READ') {
        throw new Error(`INFDS ${source.infds} : position du curseur non fournie par le terminal (étape de scénario sans « cursor »)`);
      }
      continue;
    }
    if (field.special === 'sflCount' && values.sflCount === undefined) {
      if (opcode === 'EXFMT' || opcode === 'READ') {
        throw new Error(`INFDS ${source.infds} : POS(380) : le format lu n'a pas de sous-fichier`);
      }
      continue;
    }
    s.runtime.setField(source.infds, field.name, values[field.special]);
  }
}

// Retient le statut du fichier, puis met à jour sa DS INFDS après une opération, réussie ou en erreur (errorStatus : statut 01xxx)
export function updateInfds(s: InterpreterState, node: FileOperationNode, state: FileState, errorStatus?: number): void {
  state.status = statusAfter(node, state, errorStatus);
  const onFormat = node.file.toUpperCase() !== state.name && ['write', 'update', 'delete'].includes(node.operation);
  writeInfds(s, { name: state.name, infds: state.infds, status: state.status, open: state.open, eof: state.eof === true, format: state.realFormat, rrn: state.file.recordNumber(), member: currentMemberName(state) },
    OPCODES[node.operation] ?? node.operation.toUpperCase(), onFormat ? 'R' : 'F');
}

// Fichier écran : 00013 WRITE sur sous-fichier plein, 00011 fin de READC, 00012 CHAIN de sous-fichier absent
export function updateDisplayInfds(s: InterpreterState, node: FileOperationNode, state: DisplayState, errorStatus?: number): void {
  const op = node.operation;
  state.status = errorStatus ?? (op === 'write' && state.eof ? 13 : op === 'readc' ? (state.eof ? 11 : 0) : op === 'chain' ? (state.found ? 0 : 12) : 0);
  writeInfds(s, { name: state.file, infds: state.infds, status: state.status, open: true, eof: state.eof === true, format: node.file.toUpperCase(), aid: state.aid, cursor: state.cursor, subfileCount: state.subfileCount },
    op === 'exfmt' ? 'EXFMT' : OPCODES[op] ?? op.toUpperCase(), 'R');
}
