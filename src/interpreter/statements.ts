import { isPointer } from '../pointers';
import { splitQualified } from '../qualified';
import { executeSqlTransaction } from './commitment';
import { describeType, describeValue, isDataStructure } from '../datatypes';
import { assignDataStructure } from './ds-assign';
import { isDateTime, isDateTimeType, isDuration } from '../datetime';
import { displayText } from '../datefmt';
import { declaredType } from './calls';
import { NotSupportedError, incompatibleTypes } from '../errors';
import { valueFor } from './declarations';
import { evaluate } from './evaluate/evaluate';
import { elementTarget } from './evaluate/element';
import { formatFloat } from '../float';
import { floatLength } from './float';
import { formatNumericDsply } from './dsply-format';
import { InterpreterState } from './state';
import { assignSubstring } from './substring';
import { assignTempArray, isTempArray } from './temp-array';

export function executeAssignment(s: InterpreterState, node: any): void {
  if (node.substring) return assignSubstring(s, node);
  if (node.rightAdjust) return assignRightAdjusted(s, node);
  if (node.target) return assignElement(s, node);
  if (s.runtime.isArray(node.variable) && isTempArray(node.value)) return assignTempArray(s, node.variable, node.value);
  if (s.runtime.isArray(node.variable)) throw s.runtime.wholeArray(node.variable);
  if (!node.variable.includes('.') && s.runtime.isStructure(node.variable)) return assignDataStructure(s, node);
  assignTo(s, node.variable, valueFor(s, node.value, s.runtime.getType(node.variable), node.variable));
}

// arr(i) = valeur : la valeur est calculée avant l'index, puis contrôlée et convertie au type de l'élément
function assignElement(s: InterpreterState, node: any): void {
  const { name, field } = node.target;
  if (s.runtime.isDsArray(name) && !field) return assignDataStructure(s, node);
  const value = valueFor(s, node.value, s.runtime.getType(field ? `${name}.${field}` : name), `${name}(…)${field ? `.${field}` : ''}`);
  const at = elementTarget(s, node.target);
  if (field) s.runtime.setElementFields(name, at, [[field, value]]);
  else s.runtime.setElement(name, at, value);
}

// EVALR : la valeur caractère est cadrée à droite dans la cible (blancs à gauche, troncature à gauche)
function assignRightAdjusted(s: InterpreterState, node: any): void {
  const target = node.target ? (node.target.field ? `${node.target.name}.${node.target.field}` : node.target.name) : node.variable;
  if (s.runtime.isArray(target) && !node.target) throw s.runtime.wholeArray(target);
  const type = s.runtime.getType(target);
  // IBM i : la cible d'EVALR est une zone caractère, graphique ou UCS-2 de longueur fixe
  if (type?.typeName !== 'char') {
    throw new Error(`EVALR exige une cible caractère de longueur fixe : ${target.toUpperCase()} est ${type ? describeType(type) : 'une structure de données'}`);
  }
  const length = type.length ?? 1;
  const text = String(valueFor(s, node.value, type, target));
  const adjusted = text.length >= length ? text.slice(text.length - length) : text.padStart(length, ' ');
  const rest = { ...node, rightAdjust: false, value: { type: 'Expression', valueType: 'string', value: adjusted } };
  executeAssignment(s, rest);
}

export function assignTo(s: InterpreterState, variable: string, value: any): void {
  if (!variable.includes('.') && s.runtime.isStructure(variable)) throw dataStructureAsValue(s, variable);
  // Gestion des structures de données qualifiées
  if (variable.includes('.')) {
      const [dsName, fieldName] = splitQualified(variable);
      if (!s.runtime.hasVariable(dsName)) {
          throw new Error(`Structure de données '${dsName}' non déclarée`);
      }
      s.runtime.setField(dsName, fieldName!, value);
  } else {
      s.runtime.setVariable(variable, value);
  }
}

export function dataStructureAsValue(s: InterpreterState, name: string): Error {
  return new NotSupportedError(`Structure de données ${name.toUpperCase()} utilisée comme valeur`);
}

export function executeDsply(s: InterpreterState, node: any): void {
  // DSPLY(E) : comme une opération de fichier avec (E), %ERROR à *OFF et %STATUS à 0 au départ
  if (node.hasErrorExtender) {
    s.runtime.status = 0;
    s.lastError = false;
  }
  let msg = '';
  if (node.message) {
    // Les blancs de fin d'un char sont invisibles à l'écran
    const value = evaluate(s, node.message);
    if (isDuration(value) || isPointer(value)) throw incompatibleTypes(`DSPLY ${describeValue(value)}`);
    const numeric = (typeof value === 'number' || typeof value === 'bigint') && !s.options.readableDsply;
    const floating = typeof value === 'number' ? floatLength(s, node.message) : undefined;
    msg = (isDateTime(value) ? displayText(value, declaredType(s, node.message)?.format, s.defaultFormats) : floating ? formatFloat(value, floating) : numeric ? formatNumericDsply(s, node.message, value) : String(value)).trimEnd();
  }

  let queueInfo = '';
  if (node.queue) {
    // File vide ou *BLANK : file par défaut, rien à afficher
    const queue = String(evaluate(s, node.queue)).trim();
    if (queue !== '' && !/^\*blanks?$/i.test(queue)) queueInfo = ` (File: ${queue})`;
  }
  s.runtime.addOutput(`[DSPLY] ${msg}${queueInfo}`);

  if (node.responseVar) {
    // La réponse simulée est un caractère : les autres types de variable ne sont pas pris en charge
    const responseType = s.runtime.getType(node.responseVar);
    if (responseType && responseType.typeName !== 'char' && responseType.typeName !== 'varchar') {
      throw new NotSupportedError(`Réponse de DSPLY dans une variable de type ${describeType(responseType)}`);
    }
    const simulatedResponse = 'Y'; 
    s.runtime.addOutput(`  -> (Simulé) Réponse '${simulatedResponse}' enregistrée dans la variable '${node.responseVar}'`);
    assignTo(s, node.responseVar, simulatedResponse);
  }
}

// 🆕 MÉTHODE SQL AJOUTÉE
export function executeSQL(s: InterpreterState, node: any): void {
  if (node.declare) return;   // DECLARE CURSOR : enregistré au démarrage du programme, sans effet à l'exécution
  // OPEN : les variables hôtes sont celles du SELECT du curseur, lues à l'ouverture
  const open = /^\s*open\s+(\w+)\s*$/i.exec(node.sql);
  const sql: string = (open && s.runtime.cursorSelect(open[1])) || node.sql;
  const transaction = /^\s*(commit|rollback)\s*$/i.exec(node.sql);
  if (transaction) {
    executeSqlTransaction(s, transaction[1]);
    s.runtime.setVariable('SQLCOD', 0);
    s.runtime.setVariable('SQLSTT', '00000');
    s.runtime.addOutput('[SQL] Succès - 0 ligne(s) traitée(s)');
    return;
  }
  // Variables hôtes date/heure : les dates en SQL font l'objet d'un incrément à venir
  for (const [, name] of sql.matchAll(/:([A-Za-z_$#@][\w$#@]*(?:\.[\w$#@]+)?)/g)) {
    if (s.runtime.isArray(name.split('.')[0])) throw s.runtime.wholeArray(name);
    const type = s.runtime.getType(name);
    if (type && isDateTimeType(type.typeName)) {
      throw new Error(`Variable hôte :${name} de type ${type.typeName.toUpperCase()} dans EXEC SQL : pas encore supporté par l'interpréteur`);
    }
  }
  const result = s.runtime.executeSQL(node.sql);

  // Mettre à jour les variables RPG standard
  s.runtime.setVariable('SQLCOD', result.sqlCode);
  s.runtime.setVariable('SQLSTT', result.sqlState);

  if (/^\s*(open|fetch|close)\b/i.test(node.sql) && result.sqlCode >= 0) return;   // curseurs : pas de trace à chaque FETCH
  if (result.sqlCode === 100) {
    s.runtime.addOutput(`[SQL] Aucune ligne trouvée (SQLCOD=100)`);
  } else if (result.sqlCode < 0) {
    s.runtime.addOutput(`[SQL] Erreur: SQLCOD=${result.sqlCode}${result.message ? ` - ${result.message}` : ''}`);
  } else {
    s.runtime.addOutput(`[SQL] Succès - ${result.rowCount} ligne(s) traitée(s)`);
  }
}
