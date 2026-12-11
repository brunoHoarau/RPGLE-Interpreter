import { floatLength } from './float';
import { truncateExact } from '../float';
import { ExpressionNode, DataTypeNode, DsLike, DimNode } from '../types';
import { checkAssignable, defaultValue, describeType } from '../datatypes';
import { fromClock, isDateTime, isDateTimeType, parseIso } from '../datetime';
import { NotSupportedError, incompatibleTypes } from '../errors';
import { refuseFileFieldName } from './files/declare';
import { formatLayout, tableLayout } from './files/layout';
import { evaluate } from './evaluate/evaluate';
import { DsOrigin } from '../ds-shape';
import { InterpreterState } from './state';
import { rememberInitial } from './reset';
import { declarePsds } from './psds';
import { declareDataArea } from './data-areas';
import { declareBased } from './pointer-ops';

export const isZeroOrBlank = (expr: ExpressionNode | undefined) =>
  expr?.valueType === 'special' && /^\*(zero|blank)s?$/.test(expr.value);

// Un bouchon JSON donne les dates, heures et timestamps en texte *ISO
export function fromMock(value: any, type: DataTypeNode | undefined, what: string): any {
  if (!type || !isDateTimeType(type.typeName) || value === undefined || value === null || isDateTime(value)) return value;
  if (typeof value !== 'string') {
    throw new Error(`${what} : la valeur ${type.typeName.toUpperCase()} doit être un texte *ISO, reçu ${value}`);
  }
  const parsed = parseIso(type.typeName, value);
  if (!parsed) throw new Error(`${what} : '${value}' n'est pas une valeur ${type.typeName.toUpperCase()} *ISO valide`);
  return parsed;
}

export function executeVariableDeclaration(s: InterpreterState, node: any): void {
  refuseFileFieldName(s, node.name, node.dataType);
  const initial = initialValue(s, node.initialValue, node.dataType, node.name);
  if (node.dim) {
    s.runtime.declareArray(node.name, node.dataType, node.dim.max, node.dim.auto, () => initial);
    (node.ctdata ?? []).forEach((value: string | number, i: number) => s.runtime.setElement(node.name, i + 1, value));
  } else {
    s.runtime.declareVariable(node.name, initial, node.dataType);
  }
  if (!node.based) rememberInitial(s, [node.name]);   // variable basée : pas de valeur de RESET (octets dans le tas)
  if (node.dtaara) declareDataArea(s, node.name, node.dtaara, node.dataType);
  if (node.based) declareBased(s, node.name, node.based, node.dataType.length ?? 1, node.dim !== undefined, node.dataType);
}

// Valeur de INZ ; INZ(*SYS) et INZ(*JOB) lisent l'horloge (*JOB : date du jour, faute de travail IBM i)
export function initialValue(s: InterpreterState, expr: ExpressionNode | undefined, type: DataTypeNode, target: string): any {
  if (!expr) return defaultValue(type);
  if (expr.valueType === 'special' && (expr.value === '*sys' || expr.value === '*job') && isDateTimeType(type.typeName)) {
    return fromClock(type.typeName, s.runtime.now());
  }
  return valueFor(s, expr, type, target);
}

// Valeur d'une expression destinée à une cible typée, écrite dans le code RPG : *ZEROS et *BLANKS
// prennent la longueur de la cible, puis le type de la valeur est contrôlé comme le fait le compilateur IBM i
export function valueFor(s: InterpreterState, expr: ExpressionNode, type: DataTypeNode | undefined, target: string): any {
  let value: any;
  if (type && !isDateTimeType(type.typeName) && isZeroOrBlank(expr)) {
    value = zeroOrBlankFor(s, expr.value, type, target);
  } else {
    value = evaluate(s, expr);
  }
  checkAssignable(value, type, target, expr.valueType === 'string');
  // Flottant vers décimal ou entier : troncature de la valeur binaire exacte
  if (typeof value === 'number' && type && ['int', 'uns', 'packed', 'zoned'].includes(type.typeName) && floatLength(s, expr)) {
    return truncateExact(value, type.decimals ?? 0);
  }
  return value;
}

export function zeroOrBlankFor(s: InterpreterState, name: string, type: DataTypeNode, target: string): any {
  const zeros = name.startsWith('*zero');
  switch (type.typeName) {
    case 'char': return (zeros ? '0' : ' ').repeat(type.length ?? 1);
    case 'int': case 'uns': case 'packed': case 'zoned':
      if (!zeros) throw incompatibleTypes(`Affectation de ${name.toUpperCase()} à ${target} ${describeType(type)}`);
      return 0;
    default:
      throw new NotSupportedError(`${name.toUpperCase()} affecté à ${target} ${describeType(type)}`);
  }
}

export function executeConstantDeclaration(s: InterpreterState, node: any): void {
  refuseFileFieldName(s, node.name);
  s.runtime.setConstant(node.name, evaluate(s, node.value), node.value);
}

// DS : sa valeur de RESET, et celle de chaque sous-zone d'une DS non qualifiée (nommée seule)
export function executeDataStructure(s: InterpreterState, node: any): void {
  declareDataStructure(s, node);
  const special = node.fields.filter((f: any) => f.infds).map((f: any) => ({ name: f.name, special: f.infds }));
  if (special.length > 0) s.infdsFields.set(node.name.toUpperCase(), special);
  if (node.psds) declarePsds(s, node);
  const fields = node.isQualified ? [] : s.runtime.getShape(node.name)!.fields.map(f => f.name);
  if (!node.based) rememberInitial(s, [node.name, ...fields]);
  if (node.dtaara) declareDataArea(s, node.name, node.dtaara);
  if (node.based) declareBased(s, node.name, node.based, undefined, node.dim !== undefined);
}

function declareDataStructure(s: InterpreterState, node: any): void {
  refuseFileFieldName(s, node.name);
  if (node.like) return declareLikeDataStructure(s, node.name, node.isQualified, node.like, node.dim);
  if (!node.isQualified) for (const field of node.fields) refuseFileFieldName(s, field.name, field.dataType);
  s.runtime.declareDataStructure(node.name, node.fields.map((field: any) => ({
    name: field.name,
    type: field.dataType,
    start: field.start,
    inz: field.initialValue !== undefined,
    value: initialValue(s, field.initialValue, field.dataType, `${node.name}.${field.name}`),
  })), node.isQualified, { length: node.length }, node.dim);
}

// DS LIKEDS (sous-zones d'une DS visible), LIKEREC (format d'un DCL-F) ou EXTNAME (table de tables.json)
function declareLikeDataStructure(s: InterpreterState, name: string, qualified: boolean, like: DsLike, dim?: DimNode): void {
  let fields: { name: string; type: DataTypeNode; value: any }[];
  let link: { origin?: DsOrigin; root?: number };
  if (like.kind === 'likeds') {
    const source = s.runtime.getShape(like.name);
    if (!source) throw new Error(`LIKEDS(${like.name.toUpperCase()}) : ${like.name.toUpperCase()} n'est pas une structure de données déclarée`);
    // INZ(*LIKEDS) : valeurs de déclaration de la source (INZ), pas ses valeurs courantes
    fields = source.fields.map(f => ({ ...f, value: like.inzLike ? source.initial[f.name.toLowerCase()] : defaultValue(f.type) }));
    link = { origin: source.origin, root: source.root };
  } else {
    const layout = like.kind === 'likerec' ? formatLayout(s, like.name, like.usage) : tableLayout(s, like.name, like.format, like.usage);
    fields = layout.fields.map(f => ({ ...f, value: defaultValue(f.type) }));
    link = { origin: layout.origin };
  }
  if (!qualified) for (const field of fields) refuseFileFieldName(s, field.name, field.type, 'Sous-zone');
  s.runtime.declareDataStructure(name, fields, qualified, link, dim);
}
