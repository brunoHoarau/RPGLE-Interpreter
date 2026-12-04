import { openCommit } from '../commitment';
import { FileOperationNode } from '../../types';
import { FileResult } from '../../files';
import { RpgError, NotSupportedError, incompatibleTypes } from '../../errors';
import { executeFileChange, copyRecord } from './changes';
import { checkIoDs, kdsKey, fieldsToUpdate } from './ds-io';
import { evaluate } from '../evaluate/evaluate';
import { InterpreterState, FileState } from '../state';
import { executeScreenOperation } from '../screens/operations';
import { updateInfds, updateDisplayInfds } from './infds';
import { openMember } from './members';
import { copyProgramRecord, programKeyBytes, recordText, requireProgramDs } from './program-io';

// Statuts d'erreur de fichier (01000 à 01999) : les seuls interceptés par l'extenseur (E)
export const isFileStatus = (status: number) => status >= 1000 && status <= 1999;

export function fileState(s: InterpreterState, name: string): FileState {
  const state = s.files.get(name.toUpperCase());
  if (!state) {
    const [file] = name.toUpperCase().split('.');
    // Notation qualifiée sur un fichier non qualifié (RNF7591), sinon nom inconnu, y compris un format non qualifié d'un fichier qualifié (RNF7030)
    if (name.includes('.') && s.files.get(file) && !s.files.get(file)!.qualified) {
      throw new Error(`${name.toUpperCase()} : le fichier ${file} n'est pas qualifié, la notation fichier.format est refusée (RNF7591)`);
    }
    throw new Error(`Fichier ou format ${name.toUpperCase()} inconnu (RNF7030)`);
  }
  return state;
}

// Extenseur (E) : une erreur de fichier (RpgError 01xxx) de l'opération met %ERROR à *ON et %STATUS au statut,
// le programme continue ; une réussite met %ERROR à *OFF. Les refus « pas encore supporté », les erreurs de données
// et les erreurs d'expression traversent. Sans (E), %ERROR est inchangé.
// Les opérandes (clé, numéro d'enregistrement) sont évalués avant : (E) n'intercepte que les erreurs
// de l'opération elle-même, pas celles d'une procédure appelée dans la clé.
export function executeFileOperation(s: InterpreterState, node: FileOperationNode): void {
  if (node.operation === 'readc' && !s.displays.has(node.file.toUpperCase())) {
    throw new Error(`READC n'est permis que sur un format sous-fichier d'un fichier écran, pas sur ${node.file.toUpperCase()}`);
  }
  if (s.displays.has(node.file.toUpperCase()) || node.operation === 'exfmt') {
    const display = s.displays.get(node.file.toUpperCase());
    try {
      executeScreenOperation(s, node);
    } catch (error) {
      if (display && error instanceof RpgError) updateDisplayInfds(s, node, display, error.status);
      throw error;
    }
    if (display) updateDisplayInfds(s, node, display);
    return;
  }
  // Contrôles du compilateur (DS, %FIELDS) : avant tout accès au fichier, jamais interceptés par (E)
  const state = fileState(s, node.file);
  if (state.record) requireProgramDs(node, state);
  else if (node.resultDs) checkIoDs(s, node, state);
  if (node.fields) fieldsToUpdate(s, node, state);
  const key = state.record ? programKeyBytes(s, state, node.key ?? []) : node.kds ? kdsKey(s, node) : (node.key ?? []).map(expr => evaluate(s, expr));
  if (state.template) throw new Error(`${node.operation.toUpperCase()} ${node.file.toUpperCase()} : le fichier ${state.name} est déclaré TEMPLATE, aucune entrée-sortie (modèle de LIKEFILE)`);
  if ((state.local || state.qualified) && ['read', 'readp', 'reade', 'readpe', 'chain', 'write', 'update'].includes(node.operation) && !node.resultDs) {
    throw new Error(`${node.operation.toUpperCase()} ${node.file.toUpperCase()} : un fichier ${state.qualified ? 'QUALIFIED' : 'local'} n'a pas de zones, indiquez une DS résultat (LIKEREC) (ligne ${node.line})`);
  }
  if (!node.extender?.error) {
    try {
      performFileOperation(s, node, key);
    } catch (error) {
      if (error instanceof RpgError) updateInfds(s, node, state, error.status);
      throw error;
    }
    updateInfds(s, node, state);
    return;
  }
  // %STATUS est remis à 0 avant toute opération avec (E)
  s.runtime.status = 0;
  try {
    performFileOperation(s, node, key);
  } catch (error) {
    if (!(error instanceof RpgError) || !isFileStatus(error.status)) throw error;
    s.lastError = true;
    s.runtime.status = error.status;
    updateInfds(s, node, state, error.status);
    s.runtime.addOutput(`[JOBLOG] ${error.message} - interceptée par l'extenseur (E)`);
    return;
  }
  s.lastError = false;
  updateInfds(s, node, state);
}

export function performFileOperation(s: InterpreterState, node: FileOperationNode, key: any[]): void {
  const state = fileState(s, node.file);
  const file = state.file;
  if (node.operation === 'open') {
    if (state.open) throw new RpgError(1215, `Fichier ${file.name} déjà ouvert (RNX1215)`);
    openMember(s, state);
    openCommit(s, state);
    state.open = true;
    state.eof = state.found = state.equal = false;
    file.reset();
    return;
  }
  if (node.operation === 'close') {
    if (!state.open) throw new NotSupportedError(`CLOSE du fichier ${file.name} déjà fermé (comportement IBM i non vérifié)`);
    state.open = false;
    file.release();
    return;
  }
  if (state.member?.selection.all && !['read', 'readp', 'update', 'unlock'].includes(node.operation)) {
    throw new NotSupportedError(`${node.operation.toUpperCase()} ${file.name} : EXTMBR('*ALL') ne permet que READ, READP et UPDATE (accès par clé, écriture et suppression non simulés)`);
  }
  if (node.operation === 'write' || node.operation === 'update' || node.operation === 'delete' || node.operation === 'unlock') {
    executeFileChange(s, node, state, key);
    return;
  }
  if (!state.open) throw new RpgError(1211, `Fichier ${file.name} non ouvert (RNX1211)`);

  // READE / READPE sans clé : clé complète du dernier enregistrement lu
  const equalKey = node.lastKey ? 'last' as const : key;
  // Extenseur (N) : lecture sans verrou
  const options = { noLock: node.extender?.noLock === true };
  let result: FileResult;
  switch (node.operation) {
    case 'read': result = file.read(options); break;
    case 'readp': result = file.readp(options); break;
    case 'reade': result = file.reade(equalKey, options); break;
    case 'readpe': result = file.readpe(equalKey, options); break;
    case 'chain':
      if (!file.keyed && key.length > 1) {
        throw incompatibleTypes(`CHAIN par numéro d'enregistrement avec une liste de ${key.length} valeurs sur le fichier sans clé ${file.name}`);
      }
      result = file.keyed ? file.chain(key, options) : file.chainRrn(key[0], options);
      break;
    case 'setll': result = file.setll(node.special ?? key); break;
    case 'setgt': result = file.setgt(node.special ?? key); break;
    default: throw new Error(`Opération ${node.operation} non supportée`);
  }
  if (result.record) {
    if (state.record) copyProgramRecord(s, recordText(state, result.record), node.resultDs!);
    else copyRecord(s, state, result.record, node.resultDs);
  }

  switch (node.operation) {
    case 'read': case 'readp': case 'reade': case 'readpe':
      state.eof = s.lastIndicators.eof = result.eof;
      break;
    // %EOF(fichier) remis à *OFF par SETLL, SETGT et CHAIN réussis (%EOF sans argument inchangé) ;
    // après un CHAIN non trouvé, sa valeur IBM i n'est pas vérifiée : inconnue
    case 'chain':
      state.found = s.lastIndicators.found = result.found;
      state.eof = result.found ? false : undefined;
      break;
    case 'setll':
      state.found = s.lastIndicators.found = result.found;
      state.equal = s.lastIndicators.equal = result.equal;
      state.eof = false;
      break;
    case 'setgt':
      state.found = s.lastIndicators.found = result.found;
      state.eof = false;
      break;
  }
}
