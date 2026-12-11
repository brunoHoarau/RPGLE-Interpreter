import { Pointer, ProcPointer, isPointer, samePointer } from '../../pointers';
import { ExpressionNode } from '../../types';
import { describeValue } from '../../datatypes';
import { RpgError, STATUS_DIVIDE_BY_ZERO, NotSupportedError, incompatibleTypes } from '../../errors';
import { isZeroOrBlank } from '../declarations';
import { involvesDateTime, dateTimeOperation } from './datetime';
import { evaluate, zeroOrBlankLike } from './evaluate';
import { InterpreterState } from '../state';
import { compareEbcdic } from '../../ebcdic';
import { inOperator } from './in-operator';

// Deux chaînes de longueurs différentes se comparent comme si la plus courte
// était complétée par des blancs : 'Dupont    ' = 'Dupont'
export function compare(left: any, right: any): number {
  // Un indicateur se compare à un caractère comme '1' ou '0'
  if (typeof left === 'boolean' && typeof right === 'string') left = left ? '1' : '0';
  if (typeof right === 'boolean' && typeof left === 'string') right = right ? '1' : '0';
  if (typeof left === 'string' && typeof right === 'string') {
    const length = Math.max(left.length, right.length);
    left = left.padEnd(length, ' ');
    right = right.padEnd(length, ' ');
    // Ordre IBM i : codes EBCDIC CCSID 297, pas l'ordre Unicode
    const order = compareEbcdic(left, right);
    if (typeof order !== 'number') {
      throw new NotSupportedError(`Comparaison de chaînes contenant '${order.missing}', absent du CCSID 297`);
    }
    return order;
  }
  if (left === right) return 0;
  return left < right ? -1 : left > right ? 1 : NaN;
}

export const COMPARISONS: { [op: string]: (c: number) => boolean } = {
  '=': c => c === 0, '<>': c => c !== 0, '<': c => c < 0, '<=': c => c <= 0, '>': c => c > 0, '>=': c => c >= 0,
};

export function executeOperator(s: InterpreterState, expr: ExpressionNode): any {
  const op = expr.operator!;
  if (op === 'in') return inOperator(s, expr);
  let left: any;
  let right: any;
  if ((op === 'and' || op === 'or') && expr.left && expr.right) {
    // Court-circuit : l'opérande droit n'est évalué que si nécessaire
    const first = evaluate(s, expr.left);
    if (first === false && op === 'and') return false;
    if (first === true && op === 'or') return true;
    left = first;
    right = evaluate(s, expr.right);
  } else if (COMPARISONS[op] && isZeroOrBlank(expr.left) !== isZeroOrBlank(expr.right)) {
    if (isZeroOrBlank(expr.left)) {
      right = evaluate(s, expr.right!);
      left = zeroOrBlankLike(s, expr.left!.value, right);
    } else {
      left = evaluate(s, expr.left!);
      right = zeroOrBlankLike(s, expr.right!.value, left);
    }
  } else {
    left = expr.left ? evaluate(s, expr.left) : undefined;
    right = expr.right ? evaluate(s, expr.right) : undefined;
  }
  return applyOperator(op, left, right);
}

// Opérateur appliqué à deux valeurs déjà évaluées (aussi utilisé par IN pour comparer chaque candidat)
export function applyOperator(op: string, left: any, right: any): any {
  if (isPointer(left) || isPointer(right)) return pointerOperation(op, left, right);
  if (involvesDateTime(left) || involvesDateTime(right)) {
    return dateTimeOperation(op, left, right);
  }

  const refuse = () => incompatibleTypes(
    op === 'neg' || op === 'not'
      ? `Opérateur ${op === 'neg' ? '-' : 'NOT'} appliqué à ${describeValue(left)}`
      : `Opérateur ${op.toUpperCase()} entre ${describeValue(left)} et ${describeValue(right)}`);
  const isNum = (v: any) => typeof v === 'number';
  const isText = (v: any) => typeof v === 'string';
  const isInd = (v: any) => typeof v === 'boolean';
  const unknown = left === null || left === undefined || (op !== 'neg' && op !== 'not' && (right === null || right === undefined));

  switch (op) {
    case '+':
      if (isNum(left) && isNum(right)) return left + right;
      if (isText(left) && isText(right)) return left + right;
      if ((isText(left) && isInd(right)) || (isInd(left) && isText(right))) {
        throw new NotSupportedError('Indicateur dans une concaténation');
      }
      if (!unknown) throw refuse();
      return left + right;
    case '-': case '*': case '/': case '**':
      if (!unknown && !(isNum(left) && isNum(right))) throw refuse();
      if (op === '-') return left - right;
      if (op === '*') return left * right;
      if (op === '**') return Math.pow(left, right);
      if (right === 0) throw new RpgError(STATUS_DIVIDE_BY_ZERO, 'Division par zéro (RNX0102)');
      return left / right;
    case '=': case '<>': case '<': case '<=': case '>': case '>=': {
      const comparable = (isNum(left) && isNum(right)) || (isText(left) && isText(right)) || (isInd(left) && isInd(right))
        || (isInd(left) && isText(right)) || (isText(left) && isInd(right));
      if (!unknown && !comparable) throw refuse();
      return COMPARISONS[op](compare(left, right));
    }
    case 'and': case 'or':
      if (!unknown && !(isInd(left) && isInd(right))) throw refuse();
      return op === 'and' ? left && right : left || right;
    case 'not':
      if (!isInd(left)) throw refuse();
      return !left;
    case 'neg':
      if (!isNum(left)) throw refuse();
      return -left;
    default: throw new Error(`Opérateur non supporté: ${op}`);
  }
}

// Pointeurs : = et <> entre pointeurs ; + et - avec un entier d'octets ; différence et ordre entre pointeurs d'une même zone
function pointerOperation(op: string, left: any, right: any): any {
  const refuse = () => incompatibleTypes(`Opérateur ${op.toUpperCase()} entre ${describeValue(left)} et ${describeValue(right)}`);
  if (isPointer(left) && isPointer(right)) {
    // Un pointeur de procédure ne se compare qu'à un pointeur de procédure ou à *NULL (%PADDR : « compared with and assigned to only items of type procedure pointer »)
    if ((left instanceof ProcPointer) !== (right instanceof ProcPointer) && (left.block || right.block)) throw refuse();
    if (op === '=' || op === '<>') return samePointer(left, right) === (op === '=');
    if (!['-', '<', '<=', '>', '>='].includes(op)) throw new NotSupportedError(`Opérateur ${op.toUpperCase()} sur des pointeurs`);
    if (left.block !== right.block || !left.block) throw new Error(`Opérateur ${op.toUpperCase()} entre deux pointeurs de zones différentes (ou *NULL) : seuls des pointeurs d'une même zone allouée se comparent et se soustraient`);
    return op === '-' ? left.offset - right.offset : COMPARISONS[op](compare(left.offset, right.offset));
  }
  const pointer = isPointer(left) ? left : right;
  if (pointer instanceof ProcPointer) throw new Error(`Opérateur ${op.toUpperCase()} sur un pointeur de procédure : seuls = et <> sont permis`);
  const other = isPointer(left) ? right : left;
  if ((op === '+' && typeof other === 'number') || (op === '-' && isPointer(left) && typeof other === 'number')) {
    if (!Number.isInteger(other)) throw new Error(`Opérateur ${op.toUpperCase()} sur un pointeur : un nombre entier d'octets est attendu, reçu ${other}`);
    if (!pointer.block) throw new Error(`Opérateur ${op.toUpperCase()} sur un pointeur *NULL`);
    return new Pointer(pointer.block, pointer.offset + (op === '+' ? other : -other));
  }
  if (['*', '/', '**', 'and', 'or', 'not', 'neg'].includes(op) && (isPointer(left) && isPointer(right) || op === '*' || op === '/' || op === '**')) {
    throw new NotSupportedError(`Opérateur ${op.toUpperCase()} sur des pointeurs`);
  }
  throw refuse();
}
