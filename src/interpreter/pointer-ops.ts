// Pointeurs côté exécution : variables BASED, %ADDR, DEALLOC. Le tas et les valeurs POINTER sont dans src/pointers.ts.
import { splitQualified } from '../qualified';
import { DataTypeNode, DeallocNode, ElementRef, ExpressionNode } from '../types';
import { byteLength } from '../datatypes';
import { encodeValue, isCodable, varyingPrefix } from '../num-codec';
import { ArrayStore, elementPointer, materialize, outOfRange } from '../arrays';
import { elementIndex } from './evaluate/element';
import { NotSupportedError, RpgError } from '../errors';
import { textDsOf, TextDs, byteBackDs, dsBytes, dsByteLength, firstUnbackable } from '../ds-text';
import { Block, NULL_POINTER, Pointer, free, isPointer, readBytes, writeBytes } from '../pointers';
import { InterpreterState } from './state';

// Pointeur courant de chaque DS texte dont les octets vivent dans le tas
const dsPointers = new WeakMap<TextDs, () => Pointer>();

// Pointeur nommé par BASED(...) : variable POINTER déclarée avant la variable basée
function basingPointer(s: InterpreterState, variable: string, pointerName: string): () => Pointer {
  const name = pointerName.toUpperCase();
  if (!s.runtime.hasVariable(pointerName)) throw new Error(`BASED(${name}) de ${variable.toUpperCase()} : ${name} n'est pas déclaré`);
  if (s.runtime.getType(pointerName)?.typeName !== 'pointer') throw new Error(`BASED(${name}) de ${variable.toUpperCase()} : ${name} n'est pas un pointeur (type POINTER attendu)`);
  if (s.runtime.getType(pointerName)?.format === '*proc') throw new Error(`BASED(${name}) de ${variable.toUpperCase()} : ${name} est un pointeur de procédure, un pointeur de données est attendu`);
  // Déclarée dans la section principale, la variable basée suit le pointeur global même vue d'une procédure
  return s.runtime.callDepth === 0 ? () => s.runtime.getGlobal(pointerName) : () => s.runtime.getVariable(pointerName);
}

// Variable CHAR ou DS texte déjà déclarée : ses octets sont désormais ceux du tas, à l'adresse du pointeur
export function declareBased(s: InterpreterState, name: string, pointerName: string, charLength?: number, isArray = false, type?: DataTypeNode): void {
  const pointer = basingPointer(s, name, pointerName);
  if (isArray && type === undefined) {   // tableau de DS : éléments contigus de la taille de la DS
    const shape = s.runtime.getShape(name);
    const bad = shape && firstUnbackable(shape);
    if (!shape || bad) throw new NotSupportedError(`BASED de la DS ${name.toUpperCase()} : sous-zone ${bad ? bad.name.toUpperCase() + ' de type ' + bad.type.typeName.toUpperCase() : 'inconnue'} (seuls CHAR, PACKED, ZONED, INT, UNS, FLOAT sont supportés)`);
    s.runtime.array(name).heap = { pointer, length: dsByteLength(shape), shape };
    return;
  }
  if (isArray) {
    const numeric = type && isCodable(type);
    s.runtime.array(name).heap = { pointer, length: numeric ? byteLength(type!) : charLength!, ...(numeric ? { type } : {}) };   // éléments contigus à partir du pointeur
    return;
  }
  if (type && isCodable(type)) {
    s.runtime.setBased(name, { pointer, length: byteLength(type), type });
    return;
  }
  if (charLength !== undefined) {
    s.runtime.setBased(name, { pointer, length: charLength });
    return;
  }
  const ds = dsOf(s, name)!;
  attachDs(ds, name, pointer);
}

function attachDs(ds: TextDs, name: string, pointer: () => Pointer): void {
  const label = name.toUpperCase();
  ds.attach({ get: () => readBytes(pointer(), ds.length, label), set: value => writeBytes(pointer(), ds.length, value, label) });
  dsPointers.set(ds, pointer);
}

// Pointeur vers les octets d'une DS texte ; la première prise d'adresse déplace ses octets dans un bloc du tas
function dsAddress(ds: TextDs, name: string): Pointer {
  const known = dsPointers.get(ds);
  if (known) return known();
  const home = new Pointer(new Block(ds.text()));
  attachDs(ds, name, () => home);
  return home;
}

// %ADDR(v : *DATA) : adresse des données d'un VARCHAR = adresse du préfixe + sa taille
function dataAddress(s: InterpreterState, args: ExpressionNode[]): Pointer {
  const [arg] = args;
  const ref = arg.valueType === 'element' ? arg.value : undefined;
  const label = String(ref ? ref.name : arg.value);
  const type = s.runtime.getType(ref ? (ref.field ? `${ref.name}.${ref.field}` : ref.name) : label);
  if (type?.typeName !== 'varchar') throw new Error(`%ADDR(${label.toUpperCase()} : *DATA) : ${label.toUpperCase()} n'est pas une variable VARCHAR`);
  const base = addrBuiltin(s, [arg]);
  return new Pointer(base.block, base.offset + varyingPrefix(type));
}

// DS dont les octets sont adressables : DS texte, ou DS ordinaire à sous-zones CHAR / numériques codées (posée alors sur des octets) ; undefined si ce n'est pas une DS
export function dsOf(s: InterpreterState, name: string): TextDs | undefined {
  const value = s.runtime.getVariable(name);
  const known = textDsOf(value);
  if (known) return known;
  const shape = s.runtime.getShape(name);
  if (!shape || typeof value !== 'object' || value === null) return undefined;
  const bad = firstUnbackable(shape);
  if (bad) throw new NotSupportedError(`%ADDR ou BASED de la DS ${name.toUpperCase()} : sous-zone ${bad.name.toUpperCase()} de type ${bad.type.typeName.toUpperCase()} (seuls CHAR, PACKED, ZONED, INT, UNS sont supportés)`);
  return byteBackDs(value, shape);
}

// %ADDR(variable) : variable CHAR, DS de zones CHAR, ou sous-zone d'une telle DS
export function addrBuiltin(s: InterpreterState, args: ExpressionNode[]): Pointer {
  if (args.length === 2) return dataAddress(s, args);
  const arg = args[0];
  if (args.length === 1 && arg?.valueType === 'array') return arrayAddress(s, String(arg.value), 1);
  if (args.length === 1 && arg?.valueType === 'element') return elementAddress(s, arg.value);
  if (args.length !== 1 || arg?.valueType !== 'identifier') throw new NotSupportedError('%ADDR d\'autre chose qu\'une variable, une DS ou une de ses sous-zones');
  const name = String(arg.value);
  const [owner, field] = splitQualified(name);
  if (field !== undefined) return fieldAddress(s, name, owner, field);
  if (s.runtime.isArray(owner)) return arrayAddress(s, owner, 1);
  if (!s.runtime.hasVariable(owner)) throw new Error(`Variable non déclarée: ${name}`);
  const based = s.runtime.basedView(owner);
  if (based) return based.pointer();
  const value = s.runtime.getVariable(owner);
  const ds = dsOf(s, owner);
  if (ds) return dsAddress(ds, owner);
  const type = s.runtime.getType(owner);
  if (isCodable(type)) {
    const home = new Pointer(new Block(encodeValue(value, type!)));
    s.runtime.setBased(owner, { pointer: () => home, length: byteLength(type!), type });
    return home;
  }
  if (type?.typeName !== 'char' || type.length === undefined) throw new NotSupportedError(`%ADDR de ${name.toUpperCase()} (seuls CHAR, VARCHAR, PACKED, ZONED, INT, UNS, FLOAT et les DS sont supportés)`);
  const home = new Pointer(new Block(String(value)));
  s.runtime.setBased(owner, { pointer: () => home, length: type.length });
  return home;
}

// %ADDR(arr) et %ADDR(arr(i)) : tableau CHAR(n) de taille fixe ; à la première prise d'adresse ses éléments passent, contigus, dans un bloc du tas
function arrayAddress(s: InterpreterState, name: string, index: number): Pointer {
  const store = s.runtime.array(name);
  const type = store.type;
  if (s.runtime.isDsArray(name)) return dsArrayAddress(s, name, store, index);
  const numeric = isCodable(type);
  if ((type.typeName !== 'char' || type.length === undefined) && !numeric || s.runtime.isDsArray(name) || store.auto) {
    throw new NotSupportedError(`%ADDR de ${name.toUpperCase()} (seuls les tableaux CHAR, VARCHAR, PACKED, ZONED, INT, UNS et FLOAT de taille fixe sont supportés)`);
  }
  if (index < 1 || index > store.max) throw outOfRange(name, index);
  if (!store.heap) {
    const size = byteLength(type);
    const home = new Pointer(new Block(materialize(store).map(v => numeric ? encodeValue(v, type) : String(v).padEnd(size)).join('')));
    store.heap = { pointer: () => home, length: size, ...(numeric ? { type } : {}) };
  }
  return elementPointer(store.heap, index);
}

// %ADDR(ds(i)) : tableau de DS de taille fixe ; à la première prise d'adresse ses éléments passent, contigus, dans un bloc du tas
function dsArrayAddress(s: InterpreterState, name: string, store: ArrayStore, index: number): Pointer {
  const shape = s.runtime.getShape(name);
  const bad = shape && firstUnbackable(shape);
  if (!shape || bad || store.auto) {
    throw new NotSupportedError(`%ADDR de la DS ${name.toUpperCase()} (${store.auto ? 'DIM(*AUTO) non supporté' : bad ? 'sous-zone ' + bad.name.toUpperCase() + ' de type ' + bad.type.typeName.toUpperCase() : 'disposition inconnue'} ; seuls CHAR, PACKED, ZONED, INT, UNS, FLOAT sont supportés)`);
  }
  if (index < 1 || index > store.max) throw outOfRange(name, index);
  if (!store.heap) {
    const home = new Pointer(new Block(materialize(store, name).map(item => dsBytes(shape, item)).join('')));
    store.heap = { pointer: () => home, length: dsByteLength(shape), shape };
  }
  return elementPointer(store.heap, index);
}

function elementAddress(s: InterpreterState, ref: { name: string; index: ExpressionNode | '*' | '*next'; field?: string }): Pointer {
  if (ref.index === '*' || ref.index === '*next') throw new NotSupportedError(`%ADDR(${ref.name.toUpperCase()}(${ref.index})${ref.field ? '.' + ref.field.toUpperCase() : ''})`);
  const base = arrayAddress(s, ref.name, elementIndex(s, ref as ElementRef));
  if (!ref.field) return base;
  const start = s.runtime.getShape(ref.name)?.fields.find(f => f.name.toLowerCase() === ref.field!.toLowerCase())?.start;
  if (start === undefined) throw new NotSupportedError(`%ADDR(${ref.name.toUpperCase()}(…).${ref.field.toUpperCase()}) : sous-zone d'un tableau de DS inconnue`);
  return new Pointer(base.block, base.offset + start - 1);
}

function fieldAddress(s: InterpreterState, name: string, owner: string, field: string): Pointer {
  const ds = s.runtime.hasVariable(owner) ? dsOf(s, owner) : undefined;
  const start = ds ? s.runtime.getShape(owner)?.fields.find(f => f.name.toLowerCase() === field.toLowerCase())?.start : undefined;
  if (!ds || start === undefined) throw new NotSupportedError(`%ADDR(${name.toUpperCase()}) : seule une sous-zone d'une DS de zones CHAR est supportée`);
  const base = dsAddress(ds, owner);
  return new Pointer(base.block, base.offset + start - 1);
}

// DEALLOC{(EN)} pointeur : libère le bloc ; (N) remet le pointeur à *NULL en cas de succès ; (E) intercepte l'erreur
export function executeDealloc(s: InterpreterState, node: DeallocNode): void {
  if (node.extender) { s.runtime.status = 0; s.lastError = false; }
  try {
    const pointer = s.runtime.getVariable(node.pointer);
    if (!isPointer(pointer)) throw new Error(`DEALLOC ${node.pointer.toUpperCase()} : ${node.pointer.toUpperCase()} n'est pas un pointeur`);
    free(pointer);
    if (node.noPointer) s.runtime.setVariable(node.pointer, NULL_POINTER);
  } catch (error) {
    if (!node.extender || !(error instanceof RpgError)) throw error;
    s.lastError = true;
    s.runtime.status = error.status;
    s.runtime.addOutput(`[JOBLOG] ${error.message} - interceptée par l'extenseur (E)`);
  }
}
