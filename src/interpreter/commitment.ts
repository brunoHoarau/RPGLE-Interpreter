// COMMIT / ROLBK : exécution des opcodes et des instructions SQL, participation des fichiers, fin de programme.
// Le journal lui-même est dans src/commitment.ts.
//
// À vérifier IBM i : statut 00802 (COMMIT/ROLBK sans contrôle d'engagement actif : un des statuts 802 à 805, valeur exacte non
// vérifiée) ; statut 01217 de l'OPEN d'un fichier COMMIT sans engagement actif ; SQL participant sans STRCMTCTL (niveau *CHG
// par défaut de CRTSQLRPGI, hypothèse) ; ROLBK implicite en fin anormale ; verrous après COMMIT/ROLBK.
// NON IMPLÉMENTÉ : ROLBK ramène sur IBM i la position de chaque fichier à celle du dernier COMMIT (ou de l'OPEN) ;
// ici la position des fichiers est inchangée par ROLBK.
import { CommitNode } from '../types';
import { RpgError } from '../errors';
import { commitJournal, journalOf, recordTable, rollbackJournal } from '../commitment';
import { TableDefinition } from '../context';
import { evaluate } from './evaluate/evaluate';
import { FileState, InterpreterState } from './state';

export const STATUS_NO_COMMITMENT = 802;

const enabled = (s: InterpreterState) => s.options.commitmentControl !== false;

function requireCommitment(s: InterpreterState, what: string): void {
  if (!enabled(s)) {
    throw new RpgError(STATUS_NO_COMMITMENT, `${what} : contrôle d'engagement inactif (option commitmentControl: false) (statut 00802, à vérifier IBM i)`);
  }
}

function transaction(s: InterpreterState, rollback: boolean): void {
  requireCommitment(s, rollback ? 'ROLBK' : 'COMMIT');
  if (rollback) rollbackJournal(s.context); else commitJournal(s.context);
}

export function executeCommit(s: InterpreterState, node: CommitNode): void {
  if (node.extender) { s.runtime.status = 0; s.lastError = false; }
  if (node.boundary) evaluate(s, node.boundary);   // identifiant de frontière : évalué, sans effet
  try {
    transaction(s, node.rollback);
  } catch (error) {
    if (!node.extender || !(error instanceof RpgError)) throw error;
    s.lastError = true;
    s.runtime.status = error.status;
    s.runtime.addOutput(`[JOBLOG] ${error.message} - interceptée par l'extenseur (E)`);
  }
}

// exec sql commit; / exec sql rollback; : même transaction que les opcodes
export function executeSqlTransaction(s: InterpreterState, verb: string): void {
  transaction(s, verb.toLowerCase() === 'rollback');
}

// Fonction appelée avant chaque modification d'une table par un fichier natif
export function participationHook(s: InterpreterState, table: TableDefinition, state: () => FileState): () => void {
  return () => { if (state().committing) recordTable(s.context, table); };
}

// OPEN (explicite ou implicite) : le fichier participe si COMMIT, et son indicateur éventuel est ON
export function openCommit(s: InterpreterState, state: FileState): void {
  state.committing = false;
  if (!state.commit) return;
  if (!enabled(s)) {
    throw new RpgError(1217, `Fichier ${state.name} : OPEN impossible, COMMIT sans contrôle d'engagement actif (RNX1217, à vérifier IBM i)`);
  }
  const indicator = state.commit.indicator;
  if (indicator === undefined) { state.committing = true; return; }
  const value = s.runtime.getVariable(indicator);
  state.committing = value === true || value === '1';
}

export function setCommitmentEnabled(s: InterpreterState): void {
  journalOf(s.context).enabled = enabled(s);
}

// Fin du programme de premier niveau : normale = validation implicite ; anormale = ROLBK implicite
export function endTransaction(s: InterpreterState, failing: boolean): void {
  if (s.programDepth > 0 || !enabled(s)) return;
  if (failing) rollbackJournal(s.context); else commitJournal(s.context);
}
