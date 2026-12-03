import { Token, TokenType, DataTypeNode } from '../../types';
import { ParserState } from '../state';
import { unsupported } from '../constants';

// Sous-champs spéciaux d'une INFDS : mot-clé à la place du type (ILE RPG Reference, tables 19 et 20)
export type InfdsSpecial = 'file' | 'status' | 'opcode' | 'routine' | 'record' | 'open' | 'eof' | 'aid' | 'rrn' | 'cursor' | 'sflCount' | 'member';

const SPECIAL_FIELDS: Record<string, { special: InfdsSpecial; type: DataTypeNode; start: number }> = {
  '*file': { special: 'file', type: { type: 'DataType', typeName: 'char', length: 8 } as DataTypeNode, start: 1 },
  '*status': { special: 'status', type: { type: 'DataType', typeName: 'zoned', length: 5, decimals: 0 } as DataTypeNode, start: 11 },
  '*opcode': { special: 'opcode', type: { type: 'DataType', typeName: 'char', length: 6 } as DataTypeNode, start: 16 },
  '*routine': { special: 'routine', type: { type: 'DataType', typeName: 'char', length: 8 } as DataTypeNode, start: 22 },
  '*record': { special: 'record', type: { type: 'DataType', typeName: 'char', length: 8 } as DataTypeNode, start: 38 },
};
const REFUSED = ['*size', '*inp', '*out', '*mode', '*proc', '*parms'];

export const isInfds = (p: ParserState, dsName: string) => p.infdsNames.has(dsName.toLowerCase());

// Avant l'analyse des champs : une INFDS est une DS simple du programme principal
export function checkInfdsDeclaration(p: ParserState, dsName: string, qualified: boolean, token: Token): void {
  if (!isInfds(p, dsName)) return;
  if (p.inProcedure !== p.localInfds.has(dsName.toLowerCase())) {
    throw unsupported(p.inProcedure ? 'INFDS globale déclarée dans une procédure' : 'INFDS locale déclarée hors de sa procédure', token);
  }
  if (qualified) throw unsupported('INFDS qualifiée (QUALIFIED)', token);
}

// Un champ dont le type est un mot-clé spécial ; undefined si le prochain jeton n'en est pas un
export function parseSpecialField(p: ParserState, dsName: string): { special: InfdsSpecial; type: DataTypeNode; start: number } | undefined {
  const token = p.peek();
  if (token.type !== TokenType.SPECIAL_VALUE || !token.value.startsWith('*')) return undefined;
  const word = token.value.toLowerCase();
  const found = SPECIAL_FIELDS[word];
  if (!found && !REFUSED.includes(word)) return undefined;
  if (!isInfds(p, dsName)) throw unsupported(`Le mot-clé spécial ${word.toUpperCase()} hors d'une INFDS`, token);
  if (!found) throw unsupported(`Le mot-clé ${word.toUpperCase()} de l'INFDS`, token);
  p.advance();
  return found;
}

// Champ ordinaire d'une INFDS : seules les positions 9 (ouvert) et 10 (fin de fichier) sont supportées
export function ordinaryInfdsField(fieldName: string, type: DataTypeNode, pos: number | undefined, token: Token, workstn: boolean): { special: InfdsSpecial; start: number } {
  if (workstn && pos === 370 && type.typeName === 'char' && type.length === 2) return { special: 'cursor', start: 370 };
  if (workstn && pos === 380 && type.typeName === 'int' && type.length === 5) return { special: 'sflCount', start: 380 };
  if (workstn && pos === 369 && type.typeName === 'char' && type.length === 1) return { special: 'aid', start: 369 };
  if (!workstn && pos === 129 && type.typeName === 'char' && type.length === 10) return { special: 'member', start: 129 };
  if (!workstn && pos === 397 && type.typeName === 'int' && type.length === 10) return { special: 'rrn', start: 397 };
  if ((pos === 9 || pos === 10) && type.typeName === 'ind') return { special: pos === 9 ? 'open' : 'eof', start: pos };
  throw unsupported(`Champ ${fieldName.toUpperCase()} de l'INFDS (positions supportées : mots-clés spéciaux, POS(9) et POS(10) de type IND, POS(129) de type CHAR(10) : nom du membre, POS(397) de type INT(10) : numéro relatif${workstn ? ', POS(369) de type CHAR(1) : touche AID, POS(370) de type CHAR(2) : position du curseur, POS(380) de type INT(5) : nombre de lignes du sous-fichier' : ''})`, token);
}
