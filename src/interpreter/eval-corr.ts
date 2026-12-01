import { DataTypeNode, EvalCorrNode } from '../types';
import { isDataStructure } from '../datatypes';
import { NotSupportedError } from '../errors';
import { elementIndex, elementTarget } from './evaluate/element';
import { shapeOf } from './clear';
import { InterpreterState } from './state';

// Famille de type : EVAL-CORR n'affecte que les sous-zones de même nom et de types compatibles
function family(type: DataTypeNode): string {
  switch (type.typeName) {
    case 'int': case 'uns': case 'packed': case 'zoned': case 'float': return 'numérique';
    case 'char': case 'varchar': return 'caractère';
    default: return type.typeName;
  }
}

function checkDs(s: InterpreterState, name: string, element: boolean): void {
  if (!s.runtime.hasVariable(name)) throw new Error(`Variable non déclarée: ${name}`);
  const ok = element ? s.runtime.isDsArray(name) : isDataStructure(s.runtime.lookup(name));
  if (!ok) throw new NotSupportedError(`EVAL-CORR : ${name.toUpperCase()} n'est pas une structure de données${element ? ' tableau' : ''}`);
}

// EVAL-CORR a = b : chaque sous-zone de a présente aussi dans b (même nom, famille de type identique) reçoit la
// valeur de b, par la coercition normale de la sous-zone ; les autres sous-zones de a sont inchangées.
export function executeEvalCorr(s: InterpreterState, node: EvalCorrNode): void {
  const { target, source } = node;
  checkDs(s, target.name, !!target.element);
  checkDs(s, source.name, !!source.element);
  const to = shapeOf(s, target.name);
  const from = shapeOf(s, source.name);
  const pairs = to.fields.flatMap(f => {
    const match = from.fields.find(g => g.name.toLowerCase() === f.name.toLowerCase());
    return match && family(match.type) === family(f.type) ? [[f.name, match.name]] : [];
  });
  if (pairs.length === 0) throw new Error(`EVAL-CORR : aucune sous-zone commune compatible entre ${target.name.toUpperCase()} et ${source.name.toUpperCase()} (ligne ${node.line})`);
  const sourceIndex = source.element ? elementIndex(s, source.element) : undefined;
  const read = (field: string) => sourceIndex === undefined
    ? s.runtime.getField(source.name, field)
    : s.runtime.getElementField(source.name, sourceIndex, field);
  const values: [string, any][] = pairs.map(([t, f]) => [t, read(f)]);
  if (target.element) s.runtime.setElementFields(target.name, elementTarget(s, target.element), values);
  else values.forEach(([field, value]) => s.runtime.setField(target.name, field, value));
}
