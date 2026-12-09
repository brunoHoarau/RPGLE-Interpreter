// Opérateur IN : x IN tableau | %SUBARR(...) | %LIST(...) | %RANGE(bas : haut) ; résultat indicateur
import { ExpressionNode } from '../../types';
import { InterpreterState } from '../state';
import { subarrRange } from '../array-ops';
import { applyOperator } from './operators';
import { evaluate } from './evaluate';

export function inOperator(s: InterpreterState, expr: ExpressionNode): boolean {
  const value = evaluate(s, expr.left!);
  const source = expr.right!;
  if (source.valueType === 'builtin') {
    const { name, args } = source.value;
    if (name.toLowerCase() === '%range') {
      return applyOperator('>=', value, evaluate(s, args[0])) && applyOperator('<=', value, evaluate(s, args[1]));
    }
    return args.some((arg: ExpressionNode) => applyOperator('=', value, evaluate(s, arg)));
  }
  const { name, field, start, count } = source.value;
  const [first, last] = subarrRange(s, name, start, count);
  for (let i = first; i <= last; i++) {
    const element = field ? s.runtime.getElementField(name, i, field) : s.runtime.getElement(name, i);
    if (applyOperator('=', value, element)) return true;
  }
  return false;
}
