// Data areas : DTAARA, IN, OUT, UNLOCK. Les data areas vivent dans context.dataAreas (nom externe en majuscules, bibliothèque ignorée).
//
// À vérifier IBM i : la valeur de statut 00413 n'est pas utilisée (IN/OUT en erreur d'accès non simulable).
// NON IMPLÉMENTÉ : verrou pris par un autre programme (statuts 431/432) ; DTAARA(*VAR : nom) en format fixe ; *CURLIB refusé par IBM mais non contrôlé ;
// *PDA utilisable (job prestart non simulé : toujours 402) ; DS DTAARA avec sous-zones date ou DS imbriquée ; *DTAARA DEFINE (format fixe) ; création de la data area par OUT (elle doit exister dans le contexte, sauf DS *AUTO créée à blanc).
import { DataAreaInfo, DataAreaOperationNode, DataTypeNode } from '../types';
import { RpgError } from '../errors';
import { dsOf } from './pointer-ops';
import { InterpreterState } from './state';

export interface DataAreaState extends DataAreaInfo {
  variable: string;       // nom de la variable ou de la DS déclarée
  type?: DataTypeNode;    // champ simple ; absent pour une DS
  locked: boolean;
}

export const STATUS_AREA_NOT_FOUND = 401;
export const STATUS_PDA_NOT_PRESTART = 402;
export const STATUS_AREA_MISMATCH = 411;
export const STATUS_AREA_NOT_LOCKED = 412;

const areasOf = (s: InterpreterState) => (s.context.dataAreas ??= {});

export function declareDataArea(s: InterpreterState, variable: string, info: DataAreaInfo, type?: DataTypeNode): void {
  const area: DataAreaState = { ...info, variable, type, locked: false };
  s.dataAreas.set(variable.toLowerCase(), area);
  if (!info.auto) return;
  // DS *AUTO : lue et verrouillée à l'initialisation ; absente, elle est créée à blanc
  if (!(info.name in areasOf(s))) areasOf(s)[info.name] = ' '.repeat(dsOf(s, variable)!.length);
  retrieve(s, area);
  area.locked = true;
}

// Valeur de la data area dans la variable ; 401 si absente, 411 si le type ou la longueur ne correspond pas
// *PDA (paramètres d'initialisation d'un job prestart) : jamais disponible ici, le programme ne tourne pas dans un job prestart
function rejectPda(area: DataAreaState): void {
  if (area.name === '*PDA') throw new RpgError(STATUS_PDA_NOT_PRESTART, `Data area *PDA (variable ${area.variable.toUpperCase()}) : *PDA n'est pas valide pour un job non prestart (statut 00402)`);
}

function retrieve(s: InterpreterState, area: DataAreaState): void {
  rejectPda(area);
  const value = areasOf(s)[area.name];
  const label = `Data area ${area.name} (variable ${area.variable.toUpperCase()})`;
  if (value === undefined) throw new RpgError(STATUS_AREA_NOT_FOUND, `${label} introuvable dans le contexte (dataAreas) (statut 00401)`);
  const mismatch = (why: string) => new RpgError(STATUS_AREA_MISMATCH, `${label} : ${why} (statut 00411)`);
  const ds = area.type ? undefined : dsOf(s, area.variable)!;
  if (ds || area.type!.typeName === 'char') {
    const length = ds ? ds.length : area.type!.length ?? 1;
    if (typeof value !== 'string') throw mismatch('un texte est attendu');
    if (value.length !== length) throw mismatch(`${value.length} caractères, ${length} attendus`);
    if (ds) ds.setText(value); else s.runtime.setVariable(area.variable, value);
  } else {
    if (typeof value !== 'number') throw mismatch('un nombre est attendu');
    s.runtime.setVariable(area.variable, value);
  }
}

function store(s: InterpreterState, area: DataAreaState): void {
  rejectPda(area);
  const ds = area.type ? undefined : dsOf(s, area.variable)!;
  areasOf(s)[area.name] = ds ? ds.text() : s.runtime.getVariable(area.variable);
}

// Fin de programme avec LR : écriture des DS *AUTO
export function writeAutoAreas(s: InterpreterState): void {
  if (s.runtime.getVariable('*inlr') !== true) return;
  for (const area of s.dataAreas.values()) if (area.auto) store(s, area);
}

export function executeDataAreaOperation(s: InterpreterState, node: DataAreaOperationNode): void {
  if (node.extender) { s.runtime.status = 0; s.lastError = false; }
  try {
    const targets = node.area === '*dtaara' ? [...s.dataAreas.values()].filter(a => a.usrctl) : [s.dataAreas.get(node.area)!];
    for (const area of targets) apply(s, node, area);
  } catch (error) {
    if (!node.extender || !(error instanceof RpgError)) throw error;
    s.lastError = true;
    s.runtime.status = error.status;
    s.runtime.addOutput(`[JOBLOG] ${error.message} - interceptée par l'extenseur (E)`);
  }
}

// DTAARA(variable) : le nom est lu à chaque IN non verrouillé (casse conservée : « the name must be in the correct case ») ; verrouillée, la data area précédente reste utilisée
function resolveName(s: InterpreterState, area: DataAreaState): void {
  if (!area.nameVar || area.locked) return;
  const value = s.runtime.getVariable(area.nameVar);
  if (typeof value !== 'string') throw new Error(`DTAARA(${area.nameVar.toUpperCase()}) de ${area.variable.toUpperCase()} : la variable du nom doit être alphanumérique`);
  area.name = value.trim().slice(value.trim().lastIndexOf('/') + 1);
}

function apply(s: InterpreterState, node: DataAreaOperationNode, area: DataAreaState): void {
  const local = area.name === '*LDA' || area.name === '*PDA';   // *LDA et *PDA : ni verrou ni 412
  if (node.operation === 'in') {
    resolveName(s, area);
    retrieve(s, area);
    if (node.lock) area.locked = true;
  } else if (node.operation === 'out') {
    if (!area.locked && !local) {
      throw new RpgError(STATUS_AREA_NOT_LOCKED, `Data area ${area.name} : OUT sans IN *LOCK préalable (statut 00412)`);
    }
    store(s, area);
    area.locked = node.lock;
  } else {
    area.locked = false;
  }
}
