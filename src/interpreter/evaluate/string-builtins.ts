// %CONCAT et %DECPOS : séparateur spécial *NONE / *BLANK(S), décimales du type d'une expression
import { ExpressionNode } from '../../types';
import { NoSeparator, BUILTINS } from '../../builtins';
import { NotSupportedError } from '../../errors';
import { InterpreterState } from '../state';
import { formatOf } from '../dsply-format';

const isSpecial = (e: ExpressionNode, ...names: string[]) => !e.operator && e.valueType === 'special' && names.includes(e.value);

export function concatBuiltin(args: ExpressionNode[], evaluate: (e: ExpressionNode) => any): string {
  if (args.length < 3) throw new Error('%CONCAT demande au moins trois opérandes (séparateur et deux chaînes)');
  const [sep, ...parts] = args;
  const separator = isSpecial(sep, '*none') ? new NoSeparator() : isSpecial(sep, '*blank', '*blanks') ? ' ' : evaluate(sep);
  return BUILTINS['%concat'](undefined as any, separator, ...parts.map(evaluate));
}

export function decposBuiltin(s: InterpreterState, args: ExpressionNode[]): number {
  if (args.length !== 1) throw new Error('%DECPOS attend un seul argument');
  const format = formatOf(s, args[0]);
  if (!format) throw new NotSupportedError('%DECPOS de cette expression : précision du résultat non simulée');
  return format.decimals;
}
