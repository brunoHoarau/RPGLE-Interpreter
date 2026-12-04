import { Token, TokenType, DataTypeNode } from '../../types';
import { ParserState } from '../state';
import { unsupported } from '../constants';

// Sous-zones d'une PSDS (*PSDS) : valeur à poser et rafraîchir à l'exécution
export type PsdsSpecial = 'proc' | 'status' | 'routine' | 'parms' | 'prevStatus' | 'programLibrary' | 'jobName' | 'jobUser' | 'jobNumber'
  | 'date' | 'time' | 'sourceFile' | 'sourceLibrary' | 'sourceMember' | 'programName' | 'module' | 'currentUser';

const char10 = { type: 'DataType', typeName: 'char', length: 10 } as DataTypeNode;
const zoned = (length: number) => ({ type: 'DataType', typeName: 'zoned', length, decimals: 0 }) as DataTypeNode;

// Mots-clés spéciaux à la place du type, avec leur position imposée
const KEYWORDS: Record<string, { special: PsdsSpecial; type: DataTypeNode; start: number }> = {
  '*proc': { special: 'proc', type: char10, start: 1 },
  '*status': { special: 'status', type: zoned(5), start: 11 },
  '*routine': { special: 'routine', type: { type: 'DataType', typeName: 'char', length: 8 } as DataTypeNode, start: 29 },
  '*parms': { special: 'parms', type: zoned(3), start: 37 },
};

// Sous-zones par POS(n) : type imposé
const POSITIONS: Record<number, { special: PsdsSpecial; type: 'char10' | 'zoned5' | 'zoned6' }> = {
  16: { special: 'prevStatus', type: 'zoned5' },
  81: { special: 'programLibrary', type: 'char10' },
  244: { special: 'jobName', type: 'char10' },
  254: { special: 'jobUser', type: 'char10' },
  264: { special: 'jobNumber', type: 'zoned6' },
  276: { special: 'date', type: 'zoned6' },
  282: { special: 'time', type: 'zoned6' },
  304: { special: 'sourceFile', type: 'char10' },
  314: { special: 'sourceLibrary', type: 'char10' },
  324: { special: 'sourceMember', type: 'char10' },
  334: { special: 'programName', type: 'char10' },
  344: { special: 'module', type: 'char10' },
  358: { special: 'currentUser', type: 'char10' },
};
const TYPE_TEXT = { char10: 'CHAR(10)', zoned5: 'ZONED(5:0)', zoned6: 'ZONED(6:0)' };

function matches(type: DataTypeNode, expected: 'char10' | 'zoned5' | 'zoned6'): boolean {
  if (expected === 'char10') return type.typeName === 'char' && type.length === 10;
  return type.typeName === 'zoned' && type.length === (expected === 'zoned5' ? 5 : 6) && (type.decimals ?? 0) === 0;
}

// Avant l'analyse des champs : une seule PSDS, dans le programme principal
export function checkPsdsDeclaration(p: ParserState, token: Token): void {
  if (p.inProcedure) throw unsupported('PSDS déclarée dans une procédure', token);
  if (p.psdsDeclared) throw unsupported('Deux PSDS dans le même programme', token);
  p.psdsDeclared = true;
}

// Un champ de PSDS dont le type est un mot-clé spécial ; undefined si le prochain jeton n'en est pas un
export function parsePsdsKeyword(p: ParserState): { special: PsdsSpecial; type: DataTypeNode; start: number } | undefined {
  const token = p.peek();
  if (token.type !== TokenType.SPECIAL_VALUE || !token.value.startsWith('*')) return undefined;
  const found = KEYWORDS[token.value.toLowerCase()];
  if (!found) throw unsupported(`Le mot-clé ${token.value.toUpperCase()} de la PSDS`, token);
  p.advance();
  return found;
}

// Champ ordinaire d'une PSDS : POS obligatoire, parmi les positions supportées, avec le type imposé
export function ordinaryPsdsField(fieldName: string, type: DataTypeNode, pos: number | undefined, token: Token): { special: PsdsSpecial; start: number } {
  const found = pos === undefined ? undefined : POSITIONS[pos];
  if (!found) {
    const list = Object.keys(POSITIONS).join(', ');
    throw unsupported(`Champ ${fieldName.toUpperCase()} de la PSDS ${pos === undefined ? 'sans mot-clé spécial ni POS' : `à la position ${pos}`} (mots-clés : *PROC, *STATUS, *ROUTINE, *PARMS ; positions supportées : ${list})`, token);
  }
  if (!matches(type, found.type)) throw unsupported(`Champ ${fieldName.toUpperCase()} de la PSDS à la position ${pos} : le type doit être ${TYPE_TEXT[found.type]}`, token);
  return { special: found.special, start: pos! };
}
