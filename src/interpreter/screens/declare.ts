// Déclaration des fichiers écran (DCL-F … WORKSTN) : variables des zones, routine SPECIAL, appels O et C
import { FileDeclarationNode, ParameterNode } from '../../types';
import { NotSupportedError, RpgError } from '../../errors';
import { DUPLICATE_RRN, SpecialCall } from '../../screens/protocol';
import { declareFileField } from '../files/declare';
import type { DisplayFileDefinition } from '../../screens/definition';
import { DisplayState, InterpreterState } from '../state';

// Statut de fichier interceptable (MONITOR) pour 01021 ; les autres statuts 2 restent des erreurs d'exécution
export function displayError(file: string, call: SpecialCall): Error {
  const message = `fichier écran ${file} : ${call.message ?? 'erreur'} (erreur ${String(call.error).padStart(5, '0')})`;
  return call.error === DUPLICATE_RRN ? new RpgError(call.error, message) : new Error(message);
}

function callSpecial(s: InterpreterState, file: string, option: 'O' | 'C'): void {
  const routine = s.displays.get(file)!.routine;
  const call: SpecialCall = { option, status: '0', error: 0, area: '', format: '', indicators: '' };
  routine.call(call);
  if (call.status === '2') throw displayError(file, call);
}

export function declareDisplayFile(s: InterpreterState, node: FileDeclarationNode, parameters: ParameterNode[]): void {
  const name = node.name.toUpperCase();
  if (!s.options.screens) throw new NotSupportedError(`Fichier écran ${name} : exécution interactive requise`);
  const definition = s.context.displays?.[name];
  if (!definition) throw new Error(`Fichier écran ${name} absent de displays.json`);
  if (node.indds && !definition.indara) {
    throw new Error(`Fichier écran ${name} : INDDS(${node.indds}) sans "indara" dans displays.json`);
  }
  // Sur IBM i, les noms de fichiers et de formats d'un programme sont distincts
  const formats = Object.keys(definition.formats);
  if (formats.includes(name)) throw new Error(`Fichier écran ${name} : le format ${name} porte le nom du fichier`);
  for (const used of [name, ...formats]) {
    const other = s.files.get(used)?.file.name ?? s.displays.get(used)?.file;
    if (other) throw new Error(`Fichier écran ${name} : le nom ${used} est déjà utilisé par le fichier ${other}`);
  }
  for (const format of formats) {
    for (const field of definition.formats[format].fields) declareFileField(s, field.name, field.type, name, parameters);
  }
  const sfile = declareSubfiles(s, node, definition, name);
  const state: DisplayState = { file: name, definition, routine: s.options.screens(name, definition, s.options.clock), indds: node.indds, infds: node.infds, status: 0, aid: ' ',
    usage: { input: node.usage.input, output: node.usage.output }, sfile };
  s.displays.set(name, state);
  for (const format of formats) s.displays.set(format, state);
}

// SFILE(format:rang) : un par format sous-fichier ; la variable de rang est créée en packed(4:0) si elle n'existe pas
function declareSubfiles(s: InterpreterState, node: FileDeclarationNode, definition: DisplayFileDefinition, file: string): Map<string, string> {
  const sfile = new Map<string, string>();
  for (const { format, rrn } of node.sfile ?? []) {
    const target = definition.formats[format];
    if (!target) throw new Error(`SFILE(${format}:${rrn}) : format ${format} absent du fichier écran ${file}`);
    if (!target.subfile) throw new Error(`SFILE(${format}:${rrn}) : le format ${format} n'est pas un format sous-fichier`);
    sfile.set(format, rrn);
  }
  for (const [format, target] of Object.entries(definition.formats)) {
    if (target.subfile && !sfile.has(format)) throw new Error(`SFILE manquant pour le format ${format} du fichier écran ${file}`);
  }
  return sfile;
}

// Le nom de rang ne peut pas désigner autre chose qu'une variable : constante, fichier ou format (fichier écran ou base)
function checkRankName(s: InterpreterState, format: string, rrn: string): void {
  const where = `SFILE(${format}:${rrn})`;
  if (s.runtime.getConstantLiteral(rrn) !== undefined) throw new Error(`${where} : ${rrn} est une constante, une variable de rang est exigée`);
  const name = rrn.toUpperCase();
  for (const state of s.displays.values()) {
    if (state.file === name) throw new Error(`${where} : ${rrn} est déjà le nom du fichier ${state.file}`);
    if (name in state.definition.formats) throw new Error(`${where} : ${rrn} est déjà le nom du format ${name} du fichier ${state.file}`);
  }
  const file = s.files.get(name);
  if (file) throw new Error(`${where} : ${rrn} est déjà le nom du ${file.name === name ? 'fichier' : 'format'} ${name} du fichier ${file.name}`);
}

// Variables de rang de SFILE, une fois les déclarations du programme exécutées : créée en packed(4:0) si absente,
// sinon numérique sans décimales exigée
export function declareSubfileVariables(s: InterpreterState): void {
  for (const state of new Set(s.displays.values())) {
    for (const [format, rrn] of state.sfile) {
      checkRankName(s, format, rrn);
      if (!s.runtime.hasVariable(rrn)) {
        s.runtime.declareVariable(rrn, 0, { type: 'DataType', typeName: 'packed', length: 4, decimals: 0 });
        continue;
      }
      if (s.runtime.isArray(rrn)) throw new Error(`SFILE(${format}:${rrn}) : la variable de rang ${rrn} doit être scalaire (un tableau est refusé)`);
      const type = s.runtime.getType(rrn);
      const numeric = type !== undefined && ['int', 'uns', 'packed', 'zoned'].includes(type.typeName);
      if (!numeric || (type!.decimals ?? 0) !== 0) {
        throw new Error(`SFILE(${format}:${rrn}) : la variable de rang ${rrn} doit être numérique sans décimales`);
      }
    }
  }
}

// INDDS : structure de données du programme ; à contrôler une fois les déclarations exécutées.
// Une DS de moins de 99 octets est acceptée (indicateurs nommés à POS clairsemés)
export function checkDisplayIndds(s: InterpreterState): void {
  for (const state of new Set(s.displays.values())) {
    if (state.indds && !s.runtime.getShape(state.indds)) {
      throw new Error(`Fichier écran ${state.file} : INDDS(${state.indds}) : structure de données non déclarée`);
    }
  }
}

// Indicateur nn (position nn de la DS INDDS) -> nom de la sous-zone ind placée à cette position
export function inddsPositions(s: InterpreterState, state: DisplayState): Map<number, string> {
  const positions = new Map<number, string>();
  for (const field of s.runtime.getShape(state.indds ?? '')?.fields ?? []) {
    if (field.type.typeName === 'ind' && field.start >= 1 && field.start <= 99) positions.set(field.start, field.name);
  }
  return positions;
}

// Appel O de chaque fichier écran, une fois toutes les déclarations contrôlées (sinon un fichier ouvert ne serait jamais fermé)
export function openDisplayFiles(s: InterpreterState): void {
  for (const state of new Set(s.displays.values())) {
    callSpecial(s, state.file, 'O');
    state.opened = true;
  }
}

// Fin de programme : un appel C par fichier écran effectivement ouvert. Si une erreur remonte déjà (fin en
// erreur, échec d'un O), un échec de C ne la masque pas.
export function closeDisplayFiles(s: InterpreterState, failing: boolean): void {
  let failure: unknown;
  for (const state of new Set(s.displays.values())) {
    if (!state.opened) continue;
    state.opened = false;
    try {
      callSpecial(s, state.file, 'C');
    } catch (e) {
      failure = failure ?? e;
    }
  }
  if (failure !== undefined && !failing) throw failure;
}
