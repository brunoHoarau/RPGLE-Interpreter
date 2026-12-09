// Tableaux temporaires %SPLIT et %LIST : valables seulement comme source de FOR-EACH ou d'une affectation de tableau
import { ExpressionNode } from '../types';
import { checkAssignable } from '../datatypes';
import { NotSupportedError } from '../errors';
import { splitText } from '../builtins';
import { InterpreterState } from './state';
import { evaluate } from './evaluate/evaluate';

export function isTempArray(expr: ExpressionNode | undefined): boolean {
  return !!expr && !expr.operator && expr.valueType === 'builtin' && ['%split', '%list'].includes(expr.value.name.toLowerCase());
}

const isSpecial = (e: ExpressionNode, ...names: string[]) => !e.operator && e.valueType === 'special' && names.includes(e.value);

export function tempArray(s: InterpreterState, expr: ExpressionNode): any[] {
  const { name, args } = expr.value;
  if (name.toLowerCase() === '%list') {
    if (args.length === 0) throw new Error('%LIST demande au moins un opérande');
    return args.map((a: ExpressionNode) => evaluate(s, a));
  }
  if (args.length === 0 || args.length > 3) throw new Error('%SPLIT attend de 1 à 3 opérandes');
  const allSep = args.length === 3;
  if (allSep && !isSpecial(args[2], '*allsep')) throw new NotSupportedError('%SPLIT : le 3e opérande doit être *ALLSEP');
  const sepArg = args[1];
  if (!sepArg && allSep) throw new Error('%SPLIT : *ALLSEP exige le 2e opérande');
  const separators = !sepArg || isSpecial(sepArg, '*blank', '*blanks') ? ' ' : String(evaluate(s, sepArg));
  return splitText(String(evaluate(s, args[0])), separators, allSep);
}

// Affectation tableau = %SPLIT/%LIST : à partir du premier élément, les suivants restent inchangés
export function assignTempArray(s: InterpreterState, name: string, expr: ExpressionNode): void {
  if (s.runtime.isDsArray(name)) throw new NotSupportedError(`${name.toUpperCase()} = %SPLIT/%LIST : tableau de structures de données`);
  if (s.runtime.isAutoArray(name)) throw new NotSupportedError(`${name.toUpperCase()} = %SPLIT/%LIST : tableau DIM(*AUTO) (nombre d'éléments non vérifié)`);
  const values = tempArray(s, expr);
  const count = s.runtime.arrayCount(name);
  if (values.length > count) {
    throw new NotSupportedError(`${name.toUpperCase()} = ${expr.value.name.toUpperCase()} : ${values.length} éléments pour un tableau de ${count} (comportement IBM i non vérifié)`);
  }
  values.forEach((value, i) => {
    checkAssignable(value, s.runtime.getType(name), name, false);
    s.runtime.setElement(name, i + 1, value);
  });
}
