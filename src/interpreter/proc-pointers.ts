// Pointeurs de procédure : %PADDR (adresse d'un point d'entrée lié) et appel par un prototype EXTPROC(pointeur).
// Un pointeur de procédure ne porte que le nom du point d'entrée (sensible à la casse, comme IBM i) ; il est résolu à l'appel.
// NON IMPLÉMENTÉ : pointeur de procédure en sous-zone de DS ou élément de tableau ; EXTPROC(*CL / *JAVA : ...) ; %PADDR dans les spécifications de définition de constante.
import { ExpressionNode, PrototypeNode } from '../types';
import { InterpreterState } from './state';
import { ProcPointer } from '../pointers';
import { RpgError, STATUS_CALL_NOT_FOUND } from '../errors';
import { callExternal, callProcedure } from './calls';

// Point d'entrée désigné par un prototype : EXTPROC('nom') tel quel, sinon le nom du prototype en majuscules
const entryOf = (proto: PrototypeNode): string => proto.explicitName ? proto.externalName : proto.name.toUpperCase();

// %PADDR('NOM') ou %PADDR(prototype | procédure)
export function paddrBuiltin(s: InterpreterState, args: ExpressionNode[]): ProcPointer {
  const arg = args[0];
  const name = String(arg.value);
  if (arg.valueType === 'string') return new ProcPointer(name);
  const proto = s.prototypes.get(name.toLowerCase());
  if (proto) {
    if (proto.kind === 'program') throw new Error(`%PADDR(${name.toUpperCase()}) : prototype de programme (EXTPGM) refusé, un prototype de procédure liée est attendu`);
    if (proto.externalPointer) throw new Error(`%PADDR(${name.toUpperCase()}) : prototype dont EXTPROC est un pointeur de procédure`);
    return new ProcPointer(entryOf(proto));
  }
  const proc = s.procedures.get(name.toLowerCase());
  if (proc) return new ProcPointer(proc.name.toUpperCase());
  throw new Error(`%PADDR(${name.toUpperCase()}) : ni un prototype ni une procédure (un littéral ou un nom de prototype est attendu)`);
}

// Appel d'un prototype dont EXTPROC est un pointeur : le pointeur courant désigne une procédure du programme ou un prototype externe
export function callThroughPointer(s: InterpreterState, proto: PrototypeNode, argExprs: ExpressionNode[]): any {
  const pointer = s.runtime.getVariable(proto.externalPointer!);
  if (!(pointer instanceof ProcPointer)) {
    throw new RpgError(STATUS_CALL_NOT_FOUND, `Appel de ${proto.name.toUpperCase()} : le pointeur de procédure ${proto.externalPointer!.toUpperCase()} vaut *NULL`);
  }
  const entry = pointer.entry;
  for (const proc of s.procedures.values()) {
    if (proc.name.toUpperCase() === entry) return callProcedure(s, proc.name, argExprs);
  }
  for (const target of s.prototypes.values()) {
    if (!target.externalPointer && target.kind === 'procedure' && entryOf(target) === entry) return callExternal(s, target, argExprs);
  }
  throw new RpgError(STATUS_CALL_NOT_FOUND, `Appel de ${proto.name.toUpperCase()} : le pointeur de procédure désigne ${entry}, point d'entrée introuvable`);
}
