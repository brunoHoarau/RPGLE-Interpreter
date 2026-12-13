// Sémantique des types RPG : valeurs par défaut, conversion à l'affectation, %CHAR
import { DataTypeNode } from './types';
import { dateTimeBytes, limitValue } from './datefmt';
import { DateTimeKind, FigurativeValue, isDateTime, isDateTimeType, isDuration, kindOf } from './datetime';
import { checkFloat } from './float';
import { NULL_POINTER, ProcPointer, isPointer } from './pointers';

// POINTER(*PROC) n'accepte que des pointeurs de procédure (ou *NULL), POINTER que des pointeurs de données ; aucun autre type n'accepte de pointeur
const pointerRefused = (value: any, type: DataTypeNode): boolean => {
  if (type.typeName !== 'pointer') return isPointer(value);
  if (!isPointer(value)) return true;
  return type.format === '*proc' ? !(value instanceof ProcPointer) && value.block !== null : value instanceof ProcPointer;
};
import { NotSupportedError, RpgError, STATUS_INVALID_NUMERIC, STATUS_OVERFLOW, incompatibleTypes } from './errors';

const INT_BITS: { [digits: number]: number } = { 3: 8, 5: 16, 10: 32, 20: 64 };

export function defaultValue(type: DataTypeNode): any {
  switch (type.typeName) {
    case 'char': return ' '.repeat(type.length ?? 0);
    case 'varchar': return '';
    case 'packed': case 'zoned': case 'int': case 'uns': case 'float': return 0;
    case 'ind': return false;
    case 'pointer': return NULL_POINTER;
    case 'date': case 'time': case 'timestamp': return limitValue(type.typeName as DateTimeKind, type.format, false);
    default: return null;
  }
}

// Convertit une valeur vers le type de la variable qui la reçoit (comme EVAL sans (H)).
// Lève RNX0103 si la valeur ne tient pas dans la cible.
export function coerce(value: any, type: DataTypeNode | undefined, target: string): any {
  if (!type || value === undefined || value === null) return value;
  if (isDateTimeType(type.typeName)) return coerceDateTime(value, type, target);
  if (value instanceof FigurativeValue) {
    throw new Error(`${value.name.toUpperCase()} affecté à ${target} ${describeType(type)} : pas encore supporté par l'interpréteur`);
  }
  if (isDateTime(value) || isDuration(value)) throw incompatibleAssignment(value, type, target);
  if (pointerRefused(value, type)) throw incompatibleAssignment(value, type, target);

  switch (type.typeName) {
    case 'char': {
      const str = toText(value);
      if (type.length === undefined) return str;
      return str.length >= type.length ? str.slice(0, type.length) : str.padEnd(type.length, ' ');
    }
    case 'varchar': {
      const str = toText(value);
      return type.length === undefined ? str : str.slice(0, type.length);
    }
    case 'int':
    case 'uns': {
      const n = Math.trunc(normalize(toNumber(value, target)));
      const bits = INT_BITS[type.length ?? 10] ?? 32;
      const [min, max] = type.typeName === 'int'
        ? [-(2 ** (bits - 1)), 2 ** (bits - 1) - 1]
        : [0, 2 ** bits - 1];
      if (n < min || n > max) throw overflow(value, type, target);
      return n;
    }
    case 'packed':
    case 'zoned': {
      const decimals = type.decimals ?? 0;
      const factor = 10 ** decimals;
      const n = Math.trunc(normalize(toNumber(value, target) * factor)) / factor;
      const digits = type.length ?? 15;
      if (Math.abs(n) >= 10 ** (digits - decimals)) throw overflow(value, type, target);
      return n;
    }
    case 'float': {
      const n = checkFloat(toNumber(value, target));
      return type.length === 4 ? checkFloat(Math.fround(n)) : n;
    }
    case 'ind':
      if (value === '1') return true;
      if (value === '0') return false;
      return Boolean(value);
    default:
      return value;
  }
}

// Contrôle de type d'une affectation écrite dans le code RPG : le compilateur IBM i refuse un nombre dans un
// caractère (il faut %CHAR), un caractère ou un indicateur dans un nombre, un nombre ou un texte quelconque dans
// un indicateur. Les dates et durées relèvent de coerce ; les données (bouchons, SQL) ne passent pas par ici.
// Un caractère affecté à un indicateur est accepté par le compilateur (seul un littéral est refusé) : '1' ou '0' à l'exécution,
// toute autre valeur arrête le programme (pas encore supporté)
export function checkAssignable(value: any, type: DataTypeNode | undefined, target: string, isLiteral = true): void {
  if (!type || value === undefined || value === null) return;
  if (isDateTimeType(type.typeName) || value instanceof FigurativeValue || isDateTime(value) || isDuration(value)) return;
  const refuse = () => { throw incompatibleAssignment(value, type, target); };
  if (pointerRefused(value, type)) refuse();
  switch (type.typeName) {
    case 'char': case 'varchar':
      if (typeof value === 'number') refuse();
      return;
    case 'int': case 'uns': case 'packed': case 'zoned': case 'float':
      if (typeof value !== 'number') refuse();
      return;
    case 'ind':
      if (typeof value === 'boolean') return;
      if (value !== '1' && value !== '0') {
        if (typeof value === 'string' && !isLiteral) {
          throw new NotSupportedError(`Affectation de ${describeValue(value)} à l'indicateur ${target}`);
        }
        refuse();
      }
      return;
  }
}

// %CHAR : un décimal garde ses décimales déclarées, sans zéros de tête (0.5 -> '.50')
export function formatChar(value: any, type: DataTypeNode | undefined): string {
  if (typeof value === 'boolean') return value ? '1' : '0';
  if (typeof value !== 'number' || !type || (type.typeName !== 'packed' && type.typeName !== 'zoned')) {
    return String(value);
  }
  const decimals = type.decimals ?? 0;
  const text = Math.abs(value).toFixed(decimals).replace(/^0+(?=\.|$)/, decimals > 0 ? '' : '0');
  return value < 0 ? `-${text}` : text;
}

// Structure de données entière (objet de champs), par opposition à une date, une durée ou un figuratif
export function isDataStructure(value: any): boolean {
  return typeof value === 'object' && value !== null && !isDateTime(value) && !isDuration(value) && !(value instanceof FigurativeValue) && !isPointer(value);
}

// Deux types déclarés identiques : même nom, même longueur, mêmes décimales (les défauts du langage sont appliqués)
export function sameDeclaredType(a: DataTypeNode, b: DataTypeNode): boolean {
  const signature = (t: DataTypeNode) => {
    const defaultLength = t.typeName === 'int' || t.typeName === 'uns' ? 10 : t.typeName === 'char' ? 1 : undefined;
    const defaultDecimals = t.typeName === 'varchar' ? 2 : 0;
    return `${t.typeName}|${t.length ?? defaultLength}|${t.decimals ?? defaultDecimals}`;
  };
  return signature(a) === signature(b);
}

// Longueur en octets d'un champ de DS (sert à détecter les chevauchements de POS)
export function byteLength(type: DataTypeNode): number {
  const n = type.length ?? 0;
  switch (type.typeName) {
    case 'char': return n;
    case 'varchar': return n + (type.decimals === 4 || n > 65535 ? 4 : 2);
    case 'ind': return 1;
    case 'pointer': return 16;
    case 'int':
    case 'uns': {
      const digits = type.length ?? 10;
      return digits <= 3 ? 1 : digits <= 5 ? 2 : digits <= 10 ? 4 : 8;
    }
    case 'packed': return Math.floor(n / 2) + 1;
    case 'zoned': case 'float': return n;
    case 'date': case 'time': case 'timestamp': return dateTimeBytes(type.typeName, type.format);
    default: return n;
  }
}

export function describeType(type: DataTypeNode): string {
  if (type.length === undefined) return type.typeName;
  return type.decimals === undefined
    ? `${type.typeName}(${type.length})`
    : `${type.typeName}(${type.length}:${type.decimals})`;
}

function toText(value: any): string {
  if (typeof value === 'boolean') return value ? '1' : '0';
  return String(value);
}

function toNumber(value: any, target: string): number {
  if (typeof value === 'number') return value;
  if (typeof value === 'boolean') return value ? 1 : 0;
  const str = String(value).trim();
  const n = Number(str);
  if (str === '' || isNaN(n)) {
    throw new RpgError(STATUS_INVALID_NUMERIC, `Valeur non numérique '${value}' affectée à ${target} (RNX0105)`);
  }
  return n;
}

// Absorbe les erreurs d'arrondi binaire avant troncature : 1.15 * 100 = 114.99999999999999
function normalize(n: number): number {
  return Number(n.toPrecision(15));
}

function overflow(value: any, type: DataTypeNode, target: string): Error {
  return new RpgError(STATUS_OVERFLOW, `Dépassement de capacité : ${value} ne tient pas dans ${target} ${describeType(type)} (RNX0103)`);
}

// Une date, une heure ou un timestamp ne reçoit qu'une valeur du même type
function coerceDateTime(value: any, type: DataTypeNode, target: string): any {
  if (value instanceof FigurativeValue) return limitValue(type.typeName as DateTimeKind, type.format, value.name !== '*loval');
  if (kindOf(value) === type.typeName) return value;
  throw incompatibleAssignment(value, type, target);
}

function incompatibleAssignment(value: any, type: DataTypeNode, target: string): Error {
  return incompatibleTypes(`Affectation de ${describeValue(value)} à ${target} ${describeType(type)}`);
}

// Nature d'une valeur pour les messages d'erreur
export function describeValue(value: any): string {
  if (value === null || value === undefined) return 'valeur nulle';
  if (value instanceof FigurativeValue) return value.name.toUpperCase();
  if (isDuration(value)) return `durée ${value}`;
  if (isPointer(value)) return 'pointeur';
  const kind = kindOf(value);
  if (kind) return `${kind.toUpperCase()} ${value}`;
  if (typeof value === 'number') return `numérique ${value}`;
  if (typeof value === 'boolean') return 'indicateur';
  if (isDataStructure(value)) return 'structure de données';
  return `caractère '${value}'`;
}
