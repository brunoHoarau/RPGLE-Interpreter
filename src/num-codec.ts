// Représentation en mémoire IBM i des zones numériques (réf. ILE RPG, « Formats de données ») : packed, zoned, int, uns, float (IEEE 754).
// Un octet = un caractère de code 0..255, comme les blocs du tas (pointers.ts).
// Référence des octets IBM i, dont le zoned (zone F0-F9, signe D0-D9). Les fichiers décrits par programme (files/record-codec.ts) gardent
// volontairement un zoned en texte lisible : voir l'en-tête de ce fichier avant d'unifier.
//
// À vérifier IBM i : l'octet de signe lu est toléré pour A/C/E/F (positif) et B/D (négatif) ; la zone des chiffres non terminaux d'un
// zoned et le quartet de tête d'un packed de chiffres pair ne sont pas contrôlés.
import { DataTypeNode } from './types';
import { NotSupportedError, RpgError, STATUS_INVALID_DATE, STATUS_VARYING_LENGTH } from './errors';
import { DateTimeKind, isDateTime } from './datetime';
import { formatDateTimeText, parseFormatted } from './datefmt';
import { byteLength } from './datatypes';

export const STATUS_DECIMAL_DATA = 907;   // RNQ0907 : données décimales invalides

export const isCodableNumeric = (type: DataTypeNode | undefined): boolean =>
  type !== undefined && ['packed', 'zoned', 'int', 'uns', 'float'].includes(type.typeName);

const decimalError = (type: DataTypeNode, bytes: string): RpgError =>
  new RpgError(STATUS_DECIMAL_DATA, `Données décimales invalides pour ${type.typeName.toUpperCase()}(${type.length}${type.decimals ? ':' + type.decimals : ''}) : X'${[...bytes].map(c => c.charCodeAt(0).toString(16).padStart(2, '0')).join('').toUpperCase()}' (statut 00907)`);

// Chiffres du nombre à décimales fixes, sans signe, sur exactement `digits` chiffres
function digitsOf(value: number, type: DataTypeNode, digits: number): string {
  const scaled = Math.round(Math.abs(value) * 10 ** (type.decimals ?? 0));
  return String(scaled).padStart(digits, '0').slice(-digits);
}

export function encodeNumber(value: number, type: DataTypeNode): string {
  const size = byteLength(type);
  const digits = type.length ?? 0;
  switch (type.typeName) {
    case 'packed': {
      const nibbles = digitsOf(value, type, size * 2 - 1) + (value < 0 ? 'D' : 'F');
      return nibbles.replace(/../g, pair => String.fromCharCode(parseInt(pair, 16)));
    }
    case 'zoned': {
      const text = digitsOf(value, type, digits);
      return [...text].map((c, i) => String.fromCharCode((i === digits - 1 && value < 0 ? 0xD0 : 0xF0) | Number(c))).join('');
    }
    case 'float': {   // IEEE 754 gros-boutiste, 4 ou 8 octets
      const buffer = Buffer.alloc(size);
      if (size === 4) buffer.writeFloatBE(value); else buffer.writeDoubleBE(value);
      return buffer.toString('latin1');
    }
    default: {   // int, uns : gros-boutiste, complément à deux
      let n = BigInt(Math.trunc(value));
      if (n < 0n) n += 1n << BigInt(size * 8);
      let out = '';
      for (let i = 0; i < size; i++) { out = String.fromCharCode(Number(n & 0xFFn)) + out; n >>= 8n; }
      return out;
    }
  }
}

export function decodeNumber(bytes: string, type: DataTypeNode): number {
  const size = byteLength(type);
  const decimals = type.decimals ?? 0;
  const code = (i: number) => bytes.charCodeAt(i) & 0xFF;
  switch (type.typeName) {
    case 'packed': {
      let digits = '';
      for (let i = 0; i < size; i++) {
        const high = code(i) >> 4;
        const low = code(i) & 0xF;
        if (high > 9) throw decimalError(type, bytes);
        digits += high;
        if (i < size - 1) { if (low > 9) throw decimalError(type, bytes); digits += low; }
      }
      const sign = code(size - 1) & 0xF;
      if (sign < 0xA) throw decimalError(type, bytes);
      return (sign === 0xB || sign === 0xD ? -1 : 1) * Number(digits) / 10 ** decimals;
    }
    case 'zoned': {
      let digits = '';
      for (let i = 0; i < size; i++) {
        const digit = code(i) & 0xF;
        if (digit > 9) throw decimalError(type, bytes);
        digits += digit;
      }
      const zone = code(size - 1) >> 4;
      return (zone === 0xB || zone === 0xD ? -1 : 1) * Number(digits) / 10 ** decimals;
    }
    case 'float': {
      const buffer = Buffer.from(bytes, 'latin1');
      return size === 4 ? buffer.readFloatBE(0) : buffer.readDoubleBE(0);
    }
    default: {
      let n = 0n;
      for (let i = 0; i < size; i++) n = (n << 8n) | BigInt(code(i));
      if (type.typeName === 'int' && n >= 1n << BigInt(size * 8 - 1)) n -= 1n << BigInt(size * 8);
      return Number(n);
    }
  }
}

// VARCHAR(n) ou VARCHAR(n : 4) : préfixe UNS gros-boutiste de 2 ou 4 octets (longueur courante), puis n octets de données
// DATE, TIME, TIMESTAMP : le texte de la valeur dans son format (10, 8 et 26 octets en *ISO) (réf. ILE RPG : Date, Time, Timestamp Data Type)
const isDateTimeCodec = (type: DataTypeNode): boolean => type.typeName === 'date' || type.typeName === 'time' || type.typeName === 'timestamp';

export const isCodable = (type: DataTypeNode | undefined): boolean =>
  isCodableNumeric(type) || (type?.typeName === 'varchar' && type.length !== undefined) || (type !== undefined && isDateTimeCodec(type));

function encodeDateTime(value: any, type: DataTypeNode): string {
  if (!isDateTime(value) || value.kind !== type.typeName) throw new NotSupportedError(`Valeur ${String(value)} : ${type.typeName} invalide (${(type.format ?? '*iso').toUpperCase()} attendu)`);
  return formatDateTimeText(value, type.format ?? '*iso');
}

function decodeDateTime(bytes: string, type: DataTypeNode): any {
  const format = type.format ?? '*iso';
  const value = parseFormatted(type.typeName as DateTimeKind, bytes, format);
  if (!value) throw new RpgError(STATUS_INVALID_DATE, `Octets ${type.typeName} invalide : '${bytes.replace(/[^\x20-\x7E]/g, '?')}' (format ${format.toUpperCase()} attendu) (RNX0112)`);
  return value;
}

export const varyingPrefix = (type: DataTypeNode): number => (type.decimals === 4 || (type.length ?? 0) > 65535 ? 4 : 2);

function encodeVarying(value: string, type: DataTypeNode): string {
  const capacity = type.length ?? 0;
  const text = String(value).slice(0, capacity);
  let prefix = '';
  for (let i = varyingPrefix(type) - 1; i >= 0; i--) prefix += String.fromCharCode((text.length >>> (8 * i)) & 0xFF);
  return prefix + text.padEnd(capacity, ' ');
}

function decodeVarying(bytes: string, type: DataTypeNode): string {
  const size = varyingPrefix(type);
  let length = 0;
  for (let i = 0; i < size; i++) length = length * 256 + (bytes.charCodeAt(i) & 0xFF);
  if (length > (type.length ?? 0)) throw new RpgError(STATUS_VARYING_LENGTH, `Longueur ${length} d'une variable VARCHAR(${type.length}) hors limites (RNX0115)`);
  return bytes.slice(size, size + length);
}

// Octets d'une valeur de zone numérique ou VARCHAR, et réciproquement
export const encodeValue = (value: any, type: DataTypeNode): string =>
  type.typeName === 'varchar' ? encodeVarying(value, type) : isDateTimeCodec(type) ? encodeDateTime(value, type) : encodeNumber(Number(value), type);
export const decodeValue = (bytes: string, type: DataTypeNode): any =>
  type.typeName === 'varchar' ? decodeVarying(bytes, type) : isDateTimeCodec(type) ? decodeDateTime(bytes, type) : decodeNumber(bytes, type);
