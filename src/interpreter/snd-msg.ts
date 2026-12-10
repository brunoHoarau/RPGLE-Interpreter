// SND-MSG : messages du programme. Joblog : lignes [JOBLOG] *TYPE {ID} texte ; *STATUS : ligne [STATUS] texte (hors joblog).
// *ESCAPE : exception 9999, vers l'appelant par défaut (la procédure qui l'envoie ne peut pas l'intercepter), ou vers elle-même (*SELF).
// Messages avec identifiant : fichiers de messages du contexte (messages.json), &1 remplacé par le texte de remplacement ; absent : 126.
// NON IMPLÉMENTÉ : %TARGET(*EXT, *CTLBDY, *PGMBDY, procédure ou programme nommé, décalage), %MSG avec une DS comme remplacement,
// message d'échappement vers un programme appelant (le programme principal est le dernier niveau : le programme échoue).
import { SndMsgNode } from '../types';
import { RpgError } from '../errors';
import { evaluate } from './evaluate/evaluate';
import { InterpreterState } from './state';

export const STATUS_SND_MSG_FAILED = 126;
export const STATUS_ESCAPE = 9999;

const DEFAULT_ID = 'CPF9898';   // message générique : le texte est le remplacement de &1

function resolve(s: InterpreterState, node: SndMsgNode): { id?: string; text: string } {
  if (node.text) {
    const text = String(evaluate(s, node.text)).trimEnd();
    return { id: ['escape', 'notify', 'status'].includes(node.msgType) ? DEFAULT_ID : undefined, text };
  }
  const { id: idExpr, file: fileExpr, replacement } = node.msg!;
  const id = String(evaluate(s, idExpr)).trim().toUpperCase();
  const fileText = String(evaluate(s, fileExpr)).trim();
  const file = fileText.slice(fileText.lastIndexOf('/') + 1).toUpperCase();
  const template = s.context.messageFiles?.[file]?.[id];
  if (template === undefined) {
    throw new RpgError(STATUS_SND_MSG_FAILED, `SND-MSG : message ${id} introuvable dans le fichier de messages ${file} (messages.json du contexte) (statut 00126)`);
  }
  const value = replacement ? String(evaluate(s, replacement)).trimEnd() : '';
  return { id, text: template.replace('&1', () => value) };
}

export function executeSndMsg(s: InterpreterState, node: SndMsgNode): void {
  if (node.extender) { s.runtime.status = 0; s.lastError = false; }
  let message: { id?: string; text: string };
  try {
    message = resolve(s, node);
  } catch (error) {
    if (!node.extender || !(error instanceof RpgError) || error.status !== STATUS_SND_MSG_FAILED) throw error;
    s.lastError = true;
    s.runtime.status = error.status;
    s.runtime.addOutput(`[JOBLOG] ${error.message} - interceptée par l'extenseur (E)`);
    return;
  }
  const { id, text } = message;
  if (node.msgType === 'status') {
    s.runtime.addOutput(`[STATUS] ${text}`);
    return;
  }
  s.runtime.addOutput(`[JOBLOG] *${node.msgType.toUpperCase()} ${id ? `${id} ` : ''}${text}`);
  if (node.msgType !== 'escape') return;
  const error = new RpgError(STATUS_ESCAPE, `Message d'échappement ${id ?? DEFAULT_ID} : ${text} (statut 09999)`);
  if (node.target === 'caller') error.uncatchableAt = s.runtime.callDepth;
  throw error;
}
