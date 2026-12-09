// TEST(E{D|T|Z}) : validité d'une zone caractère ou numérique comme date, heure ou timestamp (*ISO, *ISO0).
// Zone plus longue que le format : caractère, les caractères de gauche ; numérique, les chiffres de droite.
// Invalide : statut 112, intercepté par (E). Les autres formats sont refusés à l'analyse.
import { DumpNode, TestNode } from '../types';
import { parseIso } from '../datetime';
import { evaluate } from './evaluate/evaluate';
import { InterpreterState } from './state';
import { STATUS_INVALID_DATE } from '../errors';

// Longueur du format : *ISO avec séparateurs, *ISO0 en chiffres seuls
const SIZE = { date: [10, 8], time: [8, 6], timestamp: [26, 20] } as const;
const SEPARATE: { [kind: string]: (d: string) => string } = {
  date: d => `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`,
  time: d => `${d.slice(0, 2)}.${d.slice(2, 4)}.${d.slice(4, 6)}`,
  timestamp: d => `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}-${d.slice(8, 10)}.${d.slice(10, 12)}.${d.slice(12, 14)}.${d.slice(14, 20)}`,
};

function isValid(node: TestNode, value: any): boolean {
  const kind = node.kind!;
  const [isoSize, digitsSize] = SIZE[kind];
  let text: string;
  if (typeof value === 'number') {
    const digits = String(Math.abs(Math.trunc(value))).padStart(digitsSize, '0').slice(-digitsSize);
    text = SEPARATE[kind](digits);
  } else if (node.format === 'iso0') {
    const digits = String(value).slice(0, digitsSize);
    text = /^[0-9]+$/.test(digits) && digits.length === digitsSize ? SEPARATE[kind](digits) : '';
  } else {
    text = String(value).slice(0, isoSize);
  }
  return parseIso(kind, text) !== undefined;
}

export function executeTest(s: InterpreterState, node: TestNode): void {
  s.runtime.status = 0;
  s.lastError = false;
  if (!node.kind) return;   // champ date, heure ou timestamp : toujours valide
  const value = evaluate(s, { type: 'Expression', value: node.field, valueType: 'identifier' });
  if (isValid(node, value)) return;
  s.lastError = true;
  s.runtime.status = STATUS_INVALID_DATE;
  s.runtime.addOutput(`[JOBLOG] ${node.field.toUpperCase()} n'est pas une valeur ${node.kind.toUpperCase()} valide (statut 00112) - interceptée par l'extenseur (E)`);
}

// DUMP : le simulateur n'imprime pas la liste des variables (spool IBM i) ; il écrit une ligne [DUMP] avec le titre.
// Exécuté seulement si DEBUG est indiqué en ctl-opt, ou avec l'extenseur (A).
export function executeDump(s: InterpreterState, node: DumpNode): void {
  if (!node.always && !s.debug) return;
  const title = node.title ? String(evaluate(s, node.title)).trimEnd() : 'DUMP';
  s.runtime.addOutput(`[DUMP] ${title}`);
}
