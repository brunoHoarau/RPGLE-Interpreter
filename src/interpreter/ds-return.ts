import { DataTypeNode, ExpressionNode } from '../types';
import { DsShape } from '../ds-shape';
import { NotSupportedError, incompatibleTypes } from '../errors';
import { InterpreterState } from './state';

// Valeur renvoyée par une procédure dont le retour est LIKEDS(modèle) : disposition du modèle et copie des valeurs
export class DsReturn {
  constructor(public procedure: string, public shape: DsShape, public values: { [field: string]: any }) {}
}

export const returnsDs = (type?: DataTypeNode): boolean => type?.typeName === 'ds';

// RETURN d'une DS : copie des valeurs (l'appelant ne partage rien avec la procédure) ; même filiation que le modèle exigée
export function returnDataStructure(s: InterpreterState, expr: ExpressionNode | undefined, type: DataTypeNode): DsReturn {
  const like = type.like!;
  const model = s.runtime.getShape(like.name);
  if (!model) throw new Error(`LIKEDS(${like.name.toUpperCase()}) : ${like.name.toUpperCase()} n'est pas une structure de données déclarée`);
  if (!expr) throw new NotSupportedError(`RETURN sans valeur dans une procédure qui renvoie une structure de données LIKEDS(${like.name.toUpperCase()})`);
  const name = expr.valueType === 'identifier' ? String(expr.value) : undefined;
  const shape = name !== undefined && !name.includes('.') ? s.runtime.getShape(name) : undefined;
  if (name === undefined || !shape) {
    throw incompatibleTypes(`RETURN doit renvoyer une structure de données LIKEDS(${like.name.toUpperCase()}) (variable DS déclarée)`);
  }
  if (shape.root !== model.root) throw incompatibleTypes(`RETURN de ${name.toUpperCase()} : structure de données sans filiation avec LIKEDS(${like.name.toUpperCase()})`);
  return new DsReturn('', model, { ...s.runtime.getVariable(name) });
}

// Une valeur DS ne se lit que par x = f(...) : ailleurs, refus
export function refuseDsValue(result: any, procedure: string): any {
  if (result instanceof DsReturn) {
    throw new NotSupportedError(`La procédure ${procedure.toUpperCase()} renvoie une structure de données : seule l'affectation simple x = ${procedure}(...) vers une structure de données est supportée`);
  }
  return result;
}
