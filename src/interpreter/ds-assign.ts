import { ExpressionNode } from '../types';
import { isDataStructure, sameDeclaredType } from '../datatypes';
import { DsShape } from '../ds-shape';
import { NotSupportedError } from '../errors';
import { elementIndex, elementTarget } from './evaluate/element';
import { InterpreterState } from './state';
import { evaluate } from './evaluate/evaluate';
import { callProcedure } from './calls';
import { DsReturn } from './ds-return';
import { textDsOf } from '../ds-text';

// Source d'une affectation de DS : une DS, ou un élément entier d'une DS tableau
interface DsSource {
  name: string;
  shape?: DsShape;   // disposition propre à la source (retour de procédure)
  read: (field: string) => any;
}

function dsSource(s: InterpreterState, expr: ExpressionNode): DsSource | undefined {
  if (expr.valueType === 'call') {   // x = f(...) : DS renvoyée par la procédure
    const result = callProcedure(s, expr.value.name, expr.value.args);
    if (!(result instanceof DsReturn)) return undefined;
    return { name: expr.value.name, shape: result.shape, read: field => result.values[field.toLowerCase()] };
  }
  if (expr.valueType === 'identifier') {
    const name = String(expr.value);
    if (name.includes('.') || !s.runtime.isStructure(name)) return undefined;
    return { name, read: field => s.runtime.getField(name, field) };
  }
  if (expr.valueType === 'element' && !expr.value.field && s.runtime.isDsArray(expr.value.name)) {
    const ref = expr.value;
    const index = elementIndex(s, ref);
    return { name: ref.name, read: field => s.runtime.getElementField(ref.name, index, field) };
  }
  return undefined;
}

// Texte à copier dans une DS texte : celui d'une autre DS texte, ou une valeur caractère ; undefined si la source est
// une autre DS (chemin champ par champ, ou refus) ; une valeur non caractère est refusée
function textSource(s: InterpreterState, expr: ExpressionNode, target: string): string | undefined {
  if (expr.valueType === 'call') return undefined;   // x = f(...) : DS renvoyée, copiée champ par champ
  if (expr.valueType === 'identifier' && !String(expr.value).includes('.') && s.runtime.isStructure(String(expr.value))) {
    return textDsOf(s.runtime.getVariable(String(expr.value)))?.text();
  }
  if (expr.valueType === 'element' && !expr.value.field && s.runtime.isDsArray(expr.value.name)) return undefined;
  const value = evaluate(s, expr);
  if (typeof value === 'string') return value;
  throw new NotSupportedError(`Affectation à la DS texte ${target.toUpperCase()} d'une valeur qui n'est pas caractère (copie d'octets non simulée)`);
}

// Mêmes types dans le même ordre (les noms des sous-zones sont indifférents)
export const sameLayout = (to: DsShape, from: DsShape): boolean =>
  to.fields.length === from.fields.length && to.fields.every((f, i) => sameDeclaredType(f.type, from.fields[i].type));

// a = b, d(i) = b, a = d(i), d(i) = d(j) entre deux DS de même disposition (mêmes types dans le même ordre, noms
// indifférents) : copie champ par champ. IBM i copie des octets : toute autre combinaison n'est pas simulée.
export function assignDataStructure(s: InterpreterState, node: any): void {
  const target: string = node.target ? node.target.name : node.variable;
  const label = node.target ? `${target}(…)` : target;
  const text = node.target ? undefined : textDsOf(s.runtime.getVariable(target));
  const copy = text ? textSource(s, node.value, target) : undefined;
  if (text && copy !== undefined) return text.setText(copy);
  const refuse = (reason: string) => new NotSupportedError(`Affectation à la structure de données ${label.toUpperCase()} : ${reason} (copie d'octets non simulée)`);
  const source = dsSource(s, node.value);
  if (!source) throw refuse("la valeur n'est pas une structure de données");
  const to = s.runtime.getShape(target);
  const from = source.shape ?? s.runtime.getShape(source.name);
  if (!to || !from) throw refuse(`disposition de ${(to ? source.name : target).toUpperCase()} inconnue`);
  if (!sameLayout(to, from)) throw refuse(`${source.name.toUpperCase()} n'a pas la même disposition (types des sous-zones)`);
  // Valeurs lues avant toute écriture, puis passage par la coercition normale de chaque sous-zone
  const values = from.fields.map(f => source.read(f.name));
  if (node.target) {
    s.runtime.setElementFields(target, elementTarget(s, node.target), to.fields.map((f, i) => [f.name, values[i]]));
  } else {
    to.fields.forEach((f, i) => s.runtime.setField(target, f.name, values[i]));
  }
}
