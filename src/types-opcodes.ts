// Nœuds des opcodes ajoutés après la première version (réexportés par types.ts)
import type { ExpressionNode } from './types';

// DUMP{(A)} {identifiant} : always vrai avec l'extenseur A (exécuté même sans DEBUG)
export interface DumpNode {
  type: 'Dump';
  always: boolean;
  title?: ExpressionNode;
  line: number;
}

// TEST(E{D|T|Z}) {*ISO|*ISO0} zone : kind absent pour un champ date, heure ou timestamp (toujours valide)
export interface TestNode {
  type: 'Test';
  kind?: 'date' | 'time' | 'timestamp';
  format: 'iso' | 'iso0';
  field: string;
  line: number;
}

// DEALLOC{(EN)} pointeur
export interface DeallocNode {
  type: 'Dealloc';
  pointer: string;
  noPointer: boolean;   // (N) : pointeur remis à *NULL
  extender: boolean;    // (E)
  line: number;
}

// Data area associée à un champ ou à une DS (DTAARA) ; name : nom externe en majuscules, sans bibliothèque
export interface DataAreaInfo {
  name: string;
  auto: boolean;     // DS DTAARA(*AUTO) : lue à l'initialisation, écrite en fin de programme avec LR
  usrctl: boolean;   // utilisable avec IN, OUT et UNLOCK
  nameVar?: string;  // DTAARA(variable) : variable (minuscules) qui contient le nom, lue à chaque IN non verrouillé ; name est alors le dernier nom résolu
}

// IN / OUT / UNLOCK sur une data area ; area : variable en minuscules, ou '*dtaara' (toutes celles du programme)
export interface DataAreaOperationNode {
  type: 'DataAreaOperation';
  operation: 'in' | 'out' | 'unlock';
  area: string;
  lock: boolean;       // *LOCK
  extender: boolean;   // (E)
  line: number;
}

// SND-MSG{(E)} {type} texte | %MSG(id : fichier {: remplacement}) {%TARGET(*SELF | *CALLER)}
export interface SndMsgNode {
  type: 'SndMsg';
  msgType: 'info' | 'comp' | 'diag' | 'escape' | 'notify' | 'status';
  text?: ExpressionNode;
  msg?: { id: ExpressionNode; file: ExpressionNode; replacement?: ExpressionNode };
  target: 'self' | 'caller';
  extender: boolean;
  line: number;
}

// DATA-INTO{(E)} cible %DATA(document {: options}) %PARSER(analyseur) ; cible : variable, DS, tableau ou sous-zone qualifiée
export interface DataIntoNode {
  type: 'DataInto';
  target: string;
  document: ExpressionNode;
  options?: ExpressionNode;
  parser: ExpressionNode;
  extender: boolean;
  line: number;
}
