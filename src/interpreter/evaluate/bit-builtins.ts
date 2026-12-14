// %BITAND, %BITOR, %BITXOR, %BITNOT (réf. ILE RPG : %BITAND, %BITNOT, %BITOR, %BITXOR)
// Entiers : complément à deux sur la longueur de l'opérande, remplissage à gauche par des zéros ; le résultat a la
// longueur du plus grand opérande, signé si un opérande l'est. Caractères : seulement des littéraux hexadécimaux.
import { ExpressionNode } from '../../types';
import { NotSupportedError, incompatibleTypes } from '../../errors';
import { declaredType } from '../calls';
import { InterpreterState } from '../state';

type Operator = '%bitand' | '%bitor' | '%bitxor' | '%bitnot';

interface IntegerOperand { bytes: number; signed: boolean; bits: bigint }

const bytesOfDigits = (digits: number): number => (digits <= 3 ? 1 : digits <= 5 ? 2 : digits <= 10 ? 4 : 8);

function integerOperand(s: InterpreterState, node: ExpressionNode, value: number, name: string): IntegerOperand {
  let bytes: number;
  let signed: boolean;
  if (node.valueType === 'number' && Number.isInteger(value) && !node.hasDecimalPoint) {
    // Littéral entier : non signé, de la plus petite longueur qui le contient
    bytes = bytesOfDigits(String(Math.abs(value)).length);
    signed = false;
  } else {
    const type = node.valueType === 'identifier' || node.valueType === 'element' ? declaredType(s, node) : undefined;
    if (type?.typeName !== 'int' && type?.typeName !== 'uns') {
      throw new NotSupportedError(`${name} d'un opérande qui n'est pas une zone INT ou UNS, un littéral entier ou un littéral hexadécimal`);
    }
    bytes = bytesOfDigits(type.length ?? 10);
    signed = type.typeName === 'int';
  }
  const modulus = 1n << BigInt(8 * bytes);
  return { bytes, signed, bits: ((BigInt(value) % modulus) + modulus) % modulus };
}

function result(bits: bigint, bytes: number, signed: boolean, name: string): number {
  const modulus = 1n << BigInt(8 * bytes);
  const value = signed && bits >= modulus / 2n ? bits - modulus : bits;
  if (value > BigInt(Number.MAX_SAFE_INTEGER) || value < BigInt(Number.MIN_SAFE_INTEGER)) {
    throw new NotSupportedError(`${name} dont le résultat dépasse 2^53 (entiers de 8 octets)`);
  }
  return Number(value);
}

const combine = (op: Operator, a: bigint, b: bigint): bigint => (op === '%bitand' ? a & b : op === '%bitor' ? a | b : a ^ b);

function hexBytes(op: Operator, values: string[]): string {
  const width = Math.max(...values.map(v => v.length));
  // Remplissage à droite : par des bits à 1 pour %BITAND, à 0 sinon
  const fill = op === '%bitand' ? 0xFF : 0;
  let out = '';
  for (let i = 0; i < width; i++) {
    const codes = values.map(v => (i < v.length ? v.charCodeAt(i) : fill));
    out += String.fromCharCode(op === '%bitnot' ? ~codes[0] & 0xFF : codes.reduce((x, y) => Number(combine(op, BigInt(x), BigInt(y)))));
  }
  return out;
}

export function bitBuiltin(s: InterpreterState, op: Operator, args: ExpressionNode[], evaluate: (e: ExpressionNode) => any): number | string {
  const name = op.toUpperCase();
  const values = args.map(arg => evaluate(arg));
  const chars = values.filter(v => typeof v === 'string').length;
  if (chars > 0 && chars < values.length) throw incompatibleTypes(`${name}(caractère et numérique)`);
  if (chars > 0) {
    if (!args.every(arg => arg.valueType === 'string' && (arg as any).hex)) {
      throw new NotSupportedError(`${name} d'un opérande caractère qui n'est pas un littéral hexadécimal (octets EBCDIC des chaînes non représentés)`);
    }
    return hexBytes(op, values);
  }
  if (values.some(v => typeof v !== 'number')) throw incompatibleTypes(`${name}(${typeof values.find(v => typeof v !== 'number')})`);
  const operands = values.map((v, i) => integerOperand(s, args[i], v, name));
  const bytes = Math.max(...operands.map(o => o.bytes));
  const signed = operands.some(o => o.signed);
  if (op === '%bitnot') return result(~operands[0].bits & ((1n << BigInt(8 * bytes)) - 1n), bytes, signed, name);
  return result(operands.map(o => o.bits).reduce((a, b) => combine(op, a, b)), bytes, signed, name);
}
