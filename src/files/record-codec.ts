// Codec d'enregistrement d'un fichier décrit par programme : un caractère = un octet (0-255).
// Grand-boutiste. Chars = texte tel quel ; zoned = chiffres texte (dernier chiffre J-R ou } si négatif : zone D EBCDIC).
import { DataTypeNode } from '../types';
import { NotSupportedError } from '../errors';
import { DateTimeKind, isDateTime, parseIso } from '../datetime';

const NEGATIVE_LAST = '}JKLMNOPQR';   // zone D0-D9 EBCDIC du dernier chiffre d'un zoned négatif
const DATE_BYTES: { [kind in DateTimeKind]: number } = { date: 10, time: 8, timestamp: 26 };
const INT_BYTES: { [digits: number]: number } = { 3: 1, 5: 2, 10: 4, 20: 8 };

const unsupported = (type: DataTypeNode) =>
  new NotSupportedError(`Type ${type.typeName.toUpperCase()} non supporté dans un fichier décrit par programme`);

function intBytes(type: DataTypeNode): number {
  const bytes = INT_BYTES[type.length ?? 0];
  if (!bytes) throw new NotSupportedError(`Type ${type.typeName.toUpperCase()}(${type.length}) non supporté dans un fichier décrit par programme`);
  return bytes;
}

export function byteSize(type: DataTypeNode): number {
  const length = type.length ?? 0;
  switch (type.typeName) {
    case 'char': return length;
    case 'packed': return Math.floor(length / 2) + 1;
    case 'zoned': return length;
    case 'int': case 'uns': return intBytes(type);
    case 'date': case 'time': case 'timestamp': return DATE_BYTES[type.typeName];
    default: throw unsupported(type);
  }
}

// Chiffres (entier sans signe) de value à l'échelle decimals, sur exactement `digits` chiffres
function digitsOf(type: DataTypeNode, value: number): string {
  const digits = type.length ?? 0;
  const text = Math.abs(Math.round(value * 10 ** (type.decimals ?? 0))).toString();
  if (text.length > digits) {
    throw new NotSupportedError(`Valeur ${value} : ne tient pas dans ${type.typeName.toUpperCase()}(${digits}:${type.decimals ?? 0})`);
  }
  return text.padStart(digits, '0');
}

export function encodeField(type: DataTypeNode, value: number | string): string {
  const size = byteSize(type);
  if (type.typeName === 'char') return String(value).slice(0, size).padEnd(size, ' ');
  if (type.typeName in DATE_BYTES) {
    const kind = type.typeName as DateTimeKind;
    if (!isDateTime(value) || value.kind !== kind) throw new NotSupportedError(`Valeur ${String(value)} : ${kind} invalide (*ISO attendu)`);
    return String(value);
  }
  const n = Number(value);
  const negative = n < 0;
  switch (type.typeName) {
    case 'zoned': {
      const text = digitsOf(type, n);
      return negative ? text.slice(0, -1) + NEGATIVE_LAST[Number(text.slice(-1))] : text;
    }
    case 'packed': {
      const nibbles = digitsOf(type, n).padStart(size * 2 - 1, '0') + (negative ? 'D' : 'F');
      let bytes = '';
      for (let i = 0; i < nibbles.length; i += 2) bytes += String.fromCharCode(parseInt(nibbles.slice(i, i + 2), 16));
      return bytes;
    }
    default: {   // int, uns
      const bits = BigInt(size * 8);
      const signed = type.typeName === 'int';
      const big = BigInt(Math.trunc(n));
      const max = signed ? (1n << (bits - 1n)) - 1n : (1n << bits) - 1n;
      const min = signed ? -(1n << (bits - 1n)) : 0n;
      if (big > max || big < min) throw new NotSupportedError(`Valeur ${value} : ne tient pas dans ${type.typeName.toUpperCase()}(${type.length})`);
      let unsigned = BigInt.asUintN(size * 8, big);
      let bytes = '';
      for (let i = 0; i < size; i++) { bytes = String.fromCharCode(Number(unsigned & 0xFFn)) + bytes; unsigned >>= 8n; }
      return bytes;
    }
  }
}

export function decodeField(type: DataTypeNode, bytes: string): number | string {
  if (type.typeName === 'char') return bytes;
  if (type.typeName in DATE_BYTES) {
    const kind = type.typeName as DateTimeKind;
    const value = parseIso(kind, bytes);
    if (!value) throw new NotSupportedError(`Octets ${kind} invalide : '${bytes}' (format *ISO attendu)`);
    return value as any;
  }
  const scale = 10 ** (type.decimals ?? 0);
  switch (type.typeName) {
    case 'zoned': {
      const last = bytes.slice(-1);
      const negative = NEGATIVE_LAST.includes(last);
      const digits = negative ? bytes.slice(0, -1) + NEGATIVE_LAST.indexOf(last) : bytes;
      if (!/^[0-9]+$/.test(digits)) throw new NotSupportedError(`Octets zoned invalide : '${bytes}'`);
      return (negative ? -1 : 1) * Number(digits) / scale;
    }
    case 'packed': {
      let hex = '';
      for (const ch of bytes) hex += ch.charCodeAt(0).toString(16).padStart(2, '0');
      const sign = hex.slice(-1).toUpperCase();
      if (!/^[0-9]+$/.test(hex.slice(0, -1)) || !'ACEFBD'.includes(sign)) throw new NotSupportedError(`Octets packed invalide : '${hex}'`);
      return ('BD'.includes(sign) ? -1 : 1) * Number(hex.slice(0, -1)) / scale;
    }
    default: {   // int, uns
      let unsigned = 0n;
      for (const ch of bytes) unsigned = (unsigned << 8n) | BigInt(ch.charCodeAt(0));
      const value = type.typeName === 'int' ? BigInt.asIntN(bytes.length * 8, unsigned) : unsigned;
      return Number(value);
    }
  }
}
