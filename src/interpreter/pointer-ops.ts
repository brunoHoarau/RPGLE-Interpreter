// Pointeurs côté exécution : variables BASED, %ADDR, DEALLOC. Le tas et les valeurs POINTER sont dans src/pointers.ts.
import { DeallocNode, ExpressionNode } from '../types';
import { NotSupportedError, RpgError } from '../errors';
import { textDsOf, TextDs } from '../ds-text';
import { Block, NULL_POINTER, Pointer, free, isPointer, readBytes, writeBytes } from '../pointers';
import { InterpreterState } from './state';

// Pointeur courant de chaque DS texte dont les octets vivent dans le tas
const dsPointers = new WeakMap<TextDs, () => Pointer>();

// Pointeur nommé par BASED(...) : variable POINTER déclarée avant la variable basée
function basingPointer(s: InterpreterState, variable: string, pointerName: string): () => Pointer {
  const name = pointerName.toUpperCase();
  if (!s.runtime.hasVariable(pointerName)) throw new Error(`BASED(${name}) de ${variable.toUpperCase()} : ${name} n'est pas déclaré`);
  if (s.runtime.getType(pointerName)?.typeName !== 'pointer') throw new Error(`BASED(${name}) de ${variable.toUpperCase()} : ${name} n'est pas un pointeur (type POINTER attendu)`);
  // Déclarée dans la section principale, la variable basée suit le pointeur global même vue d'une procédure
  return s.runtime.callDepth === 0 ? () => s.runtime.getGlobal(pointerName) : () => s.runtime.getVariable(pointerName);
}

// Variable CHAR ou DS texte déjà déclarée : ses octets sont désormais ceux du tas, à l'adresse du pointeur
export function declareBased(s: InterpreterState, name: string, pointerName: string, charLength?: number): void {
  const pointer = basingPointer(s, name, pointerName);
  if (charLength !== undefined) {
    s.runtime.setBased(name, { pointer, length: charLength });
    return;
  }
  const ds = textDsOf(s.runtime.getVariable(name))!;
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

// %ADDR(variable) : variable CHAR, DS de zones CHAR, ou sous-zone d'une telle DS
export function addrBuiltin(s: InterpreterState, args: ExpressionNode[]): Pointer {
  const arg = args[0];
  if (args.length !== 1 || arg?.valueType !== 'identifier') throw new NotSupportedError('%ADDR d\'autre chose qu\'une variable, une DS ou une de ses sous-zones');
  const name = String(arg.value);
  const [owner, field] = name.split('.');
  if (field !== undefined) return fieldAddress(s, name, owner, field);
  if (s.runtime.isArray(owner)) throw new NotSupportedError(`%ADDR du tableau ${name.toUpperCase()}`);
  if (!s.runtime.hasVariable(owner)) throw new Error(`Variable non déclarée: ${name}`);
  const value = s.runtime.getVariable(owner);
  const ds = textDsOf(value);
  if (ds) return dsAddress(ds, owner);
  const based = s.runtime.basedView(owner);
  if (based) return based.pointer();
  const type = s.runtime.getType(owner);
  if (type?.typeName !== 'char' || type.length === undefined) throw new NotSupportedError(`%ADDR de ${name.toUpperCase()} (seules les variables CHAR et les DS de zones CHAR sont supportées)`);
  const home = new Pointer(new Block(String(value)));
  s.runtime.setBased(owner, { pointer: () => home, length: type.length });
  return home;
}

function fieldAddress(s: InterpreterState, name: string, owner: string, field: string): Pointer {
  const ds = s.runtime.hasVariable(owner) ? textDsOf(s.runtime.getVariable(owner)) : undefined;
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
