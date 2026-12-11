// DATA-INTO : analyseur JSON intégré. Les analyseurs YAJLINTO et *JSON (bibliothèque ignorée) lisent un document JSON complet ;
import { splitQualified } from '../qualified';
// tout autre analyseur est refusé (statut 355). La racine du document est anonyme : sans path elle correspond à la variable,
// avec path=a/b ses clés a, puis b désignent l'élément cherché.
//
// À vérifier IBM i : racine anonyme (YAJLINTO), texte plus long que la variable (ici 356),
// booléen JSON vers un caractère (refusé), null (texte vide, refusé pour un numérique).
// NON IMPLÉMENTÉ : %HANDLER, doc=file, ccsid, countprefix, datasubf, case=convert, extenseur H, options de l'analyseur,
// sous-zones DS ou tableaux imbriqués, élément de tableau comme cible, PSDS « code retour externe » (368-371) et « nombre d'éléments » (372-379).
import { DataIntoNode } from '../types';
import { NotSupportedError, RpgError } from '../errors';
import { evaluate } from './evaluate/evaluate';
import { InterpreterState } from './state';
import { IntoOptions, assignArray, convert, dsEntries, mismatch, sameName } from './data-into-assign';

const STATUS_BAD_OPTION = 352;
const STATUS_NO_PARSER = 355;
const STATUS_BAD_DOCUMENT = 357;
const HANDLED = new Set([352, 354, 355, 356, 357, 358, 359]);   // statuts que l'extenseur (E) intercepte
const PARSERS = new Set(['YAJLINTO', '*JSON']);

const text = (s: InterpreterState, expr: DataIntoNode['document'], what: string): string => {
  const value = evaluate(s, expr);
  if (typeof value !== 'string') throw new Error(`DATA-INTO : ${what} doit être une expression caractère`);
  return value;
};

// 'opt=valeur opt=valeur' ; la dernière occurrence gagne ; option ou valeur invalide : 352
function parseOptions(raw: string): { options: IntoOptions; path: string[] } {
  const options: IntoOptions = { case: 'lower', caseGiven: false, trim: true, allowMissing: false, allowExtra: false };
  let path: string[] = [];
  for (const item of raw.split(/\s+/).filter(Boolean)) {
    const eq = item.indexOf('=');
    const name = (eq < 0 ? item : item.slice(0, eq)).toLowerCase();
    const value = eq < 0 ? '' : item.slice(eq + 1);
    const lower = value.toLowerCase();
    const bad = () => new RpgError(STATUS_BAD_OPTION, `DATA-INTO : option « ${item} » invalide (statut 00352)`);
    if (eq <= 0 || value === '') throw bad();
    switch (name) {
      case 'doc':
        if (lower === 'file') throw new NotSupportedError('DATA-INTO avec doc=file');
        if (lower !== 'string') throw bad();
        break;
      case 'path': path = value.split('/').filter(Boolean); break;
      case 'case':
        if (lower === 'convert') throw new NotSupportedError('DATA-INTO avec case=convert');
        if (lower !== 'lower' && lower !== 'upper' && lower !== 'any') throw bad();
        options.case = lower;
        options.caseGiven = true;
        break;
      case 'trim':
        if (lower !== 'all' && lower !== 'none') throw bad();
        options.trim = lower === 'all';
        break;
      case 'allowmissing': case 'allowextra':
        if (lower !== 'yes' && lower !== 'no') throw bad();
        if (name === 'allowmissing') options.allowMissing = lower === 'yes'; else options.allowExtra = lower === 'yes';
        break;
      case 'ccsid': case 'datasubf': case 'countprefix':
        throw new NotSupportedError(`DATA-INTO avec l'option ${name}`);
      default: throw bad();
    }
  }
  return { options, path };
}

function locate(root: any, path: string[], options: IntoOptions): any {
  let node = root;
  for (const segment of path) {
    const key = typeof node === 'object' && node !== null && !Array.isArray(node)
      ? Object.keys(node).find(k => options.caseGiven ? sameName(k, segment, options.case) : k === segment) : undefined;
    if (key === undefined) throw mismatch(`le document n'a pas d'élément « ${path.join('/')} » (path)`);
    node = node[key];
  }
  return node;
}

function transfer(s: InterpreterState, node: DataIntoNode): void {
  const parserText = text(s, node.parser, '%PARSER').trim();
  const parserName = parserText.slice(parserText.lastIndexOf('/') + 1).toUpperCase();
  const optionText = node.options ? text(s, node.options, 'les options de %DATA') : '';
  const { options, path } = parseOptions(optionText);
  if (!PARSERS.has(parserName)) throw new RpgError(STATUS_NO_PARSER, `DATA-INTO : analyseur ${parserText.toUpperCase()} indisponible, seuls YAJLINTO et *JSON sont émulés (statut 00355)`);
  let document: any;
  try {
    document = JSON.parse(text(s, node.document, '%DATA'));
  } catch (error: any) {
    throw new RpgError(STATUS_BAD_DOCUMENT, `DATA-INTO : document JSON invalide (${error.message}) (statut 00357)`);
  }
  const found = locate(document, path, options);
  const name = node.target;
  if (!name.includes('.') && s.runtime.isArray(name)) return assignArray(s, name, found, options);
  const [owner, field] = splitQualified(name);
  if (field === undefined && s.runtime.getShape(owner)) {
    const entries = dsEntries(s, owner, found, options);
    entries.forEach(([fieldName, value]) => s.runtime.setField(owner, fieldName, value));
    return;
  }
  const type = s.runtime.getType(name);
  const value = convert(found, type, name.toUpperCase(), options);
  if (field === undefined) s.runtime.setVariable(name, value); else s.runtime.setField(owner, field, value);
}

export function executeDataInto(s: InterpreterState, node: DataIntoNode): void {
  if (node.extender) { s.runtime.status = 0; s.lastError = false; }
  if (!s.runtime.hasVariable(node.target.split('.')[0]) && !s.runtime.isArray(node.target)) throw new Error(`DATA-INTO : ${node.target.toUpperCase()} n'est pas déclaré (ligne ${node.line})`);
  try {
    transfer(s, node);
  } catch (error) {
    if (!node.extender || !(error instanceof RpgError) || !HANDLED.has(error.status)) throw error;
    s.lastError = true;
    s.runtime.status = error.status;
    s.runtime.addOutput(`[JOBLOG] ${error.message} - interceptée par l'extenseur (E)`);
  }
}
