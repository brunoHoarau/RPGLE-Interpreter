import { FileOperationNode } from '../../types';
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
  name: string; infds?: string; status: number; open: boolean; eof: boolean; format: string; aid?: string; rrn?: number;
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
  };
  for (const field of fields) s.runtime.setField(source.infds, field.name, values[field.special]);
}

// Retient le statut du fichier, puis met à jour sa DS INFDS après une opération, réussie ou en erreur (errorStatus : statut 01xxx)
export function updateInfds(s: InterpreterState, node: FileOperationNode, state: FileState, errorStatus?: number): void {
  state.status = statusAfter(node, state, errorStatus);
  const onFormat = node.file.toUpperCase() !== state.name && ['write', 'update', 'delete'].includes(node.operation);
  writeInfds(s, { name: state.name, infds: state.infds, status: state.status, open: state.open, eof: state.eof === true, format: state.realFormat, rrn: state.file.recordNumber() },
    OPCODES[node.operation] ?? node.operation.toUpperCase(), onFormat ? 'R' : 'F');
}

// Fichier écran : 00013 WRITE sur sous-fichier plein, 00011 fin de READC, 00012 CHAIN de sous-fichier absent
export function updateDisplayInfds(s: InterpreterState, node: FileOperationNode, state: DisplayState, errorStatus?: number): void {
  const op = node.operation;
  state.status = errorStatus ?? (op === 'write' && state.eof ? 13 : op === 'readc' ? (state.eof ? 11 : 0) : op === 'chain' ? (state.found ? 0 : 12) : 0);
  writeInfds(s, { name: state.file, infds: state.infds, status: state.status, open: true, eof: state.eof === true, format: node.file.toUpperCase(), aid: state.aid },
    op === 'exfmt' ? 'EXFMT' : OPCODES[op] ?? op.toUpperCase(), 'R');
}
