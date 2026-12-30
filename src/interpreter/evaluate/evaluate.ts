import { editfltBuiltin, floatToNumber } from './float-builtins';
import { splitQualified } from '../../qualified';
import { floatLength } from '../float';
import { formatFloat } from '../../float';
import { bitBuiltin } from './bit-builtins';
import { editwBuiltin, limitBuiltin, sizeBuiltin } from './type-builtins';
import { ExpressionNode } from '../../types';
import { describeValue, formatChar, isDataStructure } from '../../datatypes';
import { FORMAT_BUILTINS } from '../../parser/constants';
import { displayText, formatDateTimeText } from '../../datefmt';
import { FigurativeValue, isDateTime, isDuration } from '../../datetime';
import { NotSupportedError, incompatibleTypes } from '../../errors';
import { DURATION_BUILTINS, WHOLE_NUMBER_BUILTINS, DATE_AWARE_BUILTINS, NOT_YET_DATE_BUILTINS } from './builtins';
import { FILE_BUILTINS, fileBuiltin } from '../files/builtins';
import { callProcedure, declaredType } from '../calls';
import { dataStructureAsValue } from '../statements';
import { refuseDsValue } from '../ds-return';
import { textDsOf } from '../../ds-text';
import { executeOperator } from './operators';
import { elementIndex } from './element';
import { concatBuiltin, decposBuiltin } from './string-builtins';
import { lookup } from '../array-ops';
import { editc } from '../../editc';
import { InterpreterState } from '../state';
import { addrBuiltin } from '../pointer-ops';
import { paddrBuiltin } from '../proc-pointers';
import { NULL_POINTER } from '../../pointers';

export function evaluate(s: InterpreterState, expr: ExpressionNode): any {
  if (expr.valueType === 'number') {
    return expr.value;
  }

  if (expr.valueType === 'string') {
    return expr.value;
  }

  if (expr.valueType === 'datetime') {
    return expr.value;
  }

  if (expr.valueType === 'special') {
    switch (expr.value) {
      case '*loval': case '*hival': return new FigurativeValue(expr.value);
      case '*null': return NULL_POINTER;
      case '*on': return true;
      case '*off': return false;
      case '*zero': case '*zeros': return 0;
      case '*blank': case '*blanks': return '';
      case '*allsep': throw new Error("*ALLSEP n'est valable que comme 3e opérande de %SPLIT");
      case '*none': throw new Error("*NONE n'est valable que comme séparateur de %CONCAT");
      default:
        // Indicateurs *INLR, *INxx ; les autres valeurs (*EXT, *JOBLOG) ne viennent que de DSPLY
        return /^\*in(lr|\d\d)$/.test(expr.value) ? s.runtime.getVariable(expr.value) : expr.value;
    }
  }

  if (expr.valueType === 'identifier') {
    // Gestion des structures de données qualifiées
    if (expr.value.includes('.')) {
        const [dsName, fieldName] = splitQualified(expr.value);
        if (!s.runtime.hasVariable(dsName)) {
            throw new Error(`Structure de données '${dsName}' non déclarée`);
        }
        return s.runtime.getField(dsName, fieldName!);
    }

    if (s.runtime.isArray(expr.value)) throw s.runtime.wholeArray(expr.value);
    if (s.runtime.hasVariable(expr.value)) {
        const value = s.runtime.getVariable(expr.value);
        if (isDataStructure(value)) {
          const text = textDsOf(value);   // DS texte : lue comme un CHAR de la longueur de la DS
          if (text) return text.text();
          throw dataStructureAsValue(s, expr.value);
        }
        return value;
    }
    try {
        return s.runtime.getConstant(expr.value);
    } catch {
        throw new Error(`Variable non déclarée: ${expr.value}`);
    }
  }

  if (expr.valueType === 'element') {
    const ref = expr.value;
    if (ref.field) return s.runtime.getElementField(ref.name, elementIndex(s, ref), ref.field);
    if (s.runtime.isDsArray(ref.name)) throw dataStructureAsValue(s, `${ref.name}(…)`);
    return s.runtime.getElement(ref.name, elementIndex(s, ref));
  }

  if (expr.valueType === 'call') {
    return refuseDsValue(callProcedure(s, expr.value.name, expr.value.args), expr.value.name);
  }

  if (expr.valueType === 'builtin') {
    const builtin = expr.value.name.toLowerCase();
    if (FILE_BUILTINS.has(builtin)) return fileBuiltin(s, expr.value.name, expr.value.args);
    // %ERROR : résultat de la dernière opération avec extenseur (E), *OFF au départ
    if (builtin === '%error') {
      if (expr.value.args.length > 0) throw new Error(`%ERROR n'accepte pas d'argument`);
      return s.lastError;
    }
    // %ELEM : l'argument est un nom de tableau
    if (builtin === '%elem' && ['%split', '%list'].includes(expr.value.args[0]?.value?.name?.toLowerCase())) {
      throw new NotSupportedError('%ELEM d\'un tableau temporaire %SPLIT/%LIST');
    }
    if (builtin === '%elem') return s.runtime.executeBuiltin('%elem', [s.runtime.arrayCount(expr.value.args[0].value)]);
    if (builtin === '%lookup') return s.runtime.executeBuiltin('%lookup', [lookup(s, expr.value.args)]);
    if (builtin === '%editc') return editcBuiltin(s, expr.value.args);
    if (builtin === '%concat') return concatBuiltin(expr.value.args, e => evaluate(s, e));
    if (builtin === '%decpos') return decposBuiltin(s, expr.value.args);
    if (builtin === '%parms') return s.parmCounts[s.parmCounts.length - 1] ?? 0;
    if (builtin === '%addr') return addrBuiltin(s, expr.value.args);
    if (builtin === '%paddr') return paddrBuiltin(s, expr.value.args);
    if (builtin === '%bitand' || builtin === '%bitor' || builtin === '%bitxor' || builtin === '%bitnot') {
      return bitBuiltin(s, builtin, expr.value.args, e => evaluate(s, e));
    }
    if (builtin === '%size') return sizeBuiltin(s, expr.value.args);
    if (builtin === '%editflt') return editfltBuiltin(s, expr.value.args);
    if (builtin === '%editw') return editwBuiltin(s, expr.value.args, e => evaluate(s, e));
    if (builtin === '%hival' || builtin === '%loval') return limitBuiltin(s, builtin, expr.value.args);
    const isChar = builtin === '%char';
    if ((builtin === '%int' || builtin === '%dec') && floatLength(s, expr.value.args[0])) return floatToNumber(s, builtin, expr.value.args);
    // Le 2e argument d'un %CHAR, %DATE, %TIME ou %TIMESTAMP est un format, inutile à évaluer
    const format: string | undefined = FORMAT_BUILTINS.has(builtin) && expr.value.args.length > 1 ? expr.value.args[1].value : undefined;
    const args = (format ? expr.value.args.slice(0, 1) : expr.value.args).map((arg: ExpressionNode) => evaluate(s, arg));
    // L'argument d'une durée doit être un entier garanti, quelle que soit sa valeur
    if (DURATION_BUILTINS.has(builtin) && typeof args[0] === 'number' && !isWholeNumberExpression(s, expr.value.args[0])) {
      throw new Error(`${expr.value.name.toUpperCase()} d'une valeur qui peut avoir des décimales : pas encore supporté par l'interpréteur`);
    }
    // Aucune fonction intégrée ne prend une durée en argument
    const duration = args.find(isDuration);
    if (duration) throw incompatibleTypes(`${expr.value.name.toUpperCase()}(${describeValue(duration)})`);
    if (!isChar && !DATE_AWARE_BUILTINS.has(builtin)) refuseDateArguments(s, expr.value.name, args);
    if (isChar) {
      // %CHAR(x : *ISO) n'existe que pour une date, une heure ou un timestamp
      if (format && !isDateTime(args[0])) {
        throw incompatibleTypes(`%CHAR(${describeValue(args[0])} : ${format.toUpperCase()})`);
      }
      if (format) return formatDateTimeText(args[0], format);
      // Le format dépend du type déclaré : variable, ou valeur de retour d'une procédure
      const floating = typeof args[0] === 'number' ? floatLength(s, expr.value.args[0]) : undefined;
      if (floating) return formatFloat(args[0], floating);
      const declared = declaredType(s, expr.value.args[0]);
      if (isDateTime(args[0])) return displayText(args[0], declared?.format, s.defaultFormats);
      return formatChar(args[0], declared);
    }
    return s.runtime.executeBuiltin(expr.value.name, format ? [...args, format] : args);
  }

  if (expr.operator) {
    return executeOperator(s, expr);
  }

  throw new Error(`Expression non supportée`);
}

// Vrai si l'expression est numérique sans décimales par construction (pas selon sa valeur)
export function isWholeNumberExpression(s: InterpreterState, expr: ExpressionNode | undefined): boolean {
  if (!expr) return false;
  if (expr.operator) {
    if (expr.operator === 'neg') return isWholeNumberExpression(s, expr.left);
    if (['+', '-', '*'].includes(expr.operator)) return isWholeNumberExpression(s, expr.left) && isWholeNumberExpression(s, expr.right);
    return false;
  }
  if (expr.valueType === 'number') return !expr.hasDecimalPoint;
  if (expr.valueType === 'builtin') return WHOLE_NUMBER_BUILTINS.has(expr.value.name.toLowerCase());
  const type = declaredType(s, expr);
  if (!type) return false;
  if (type.typeName === 'int' || type.typeName === 'uns') return true;
  return (type.typeName === 'packed' || type.typeName === 'zoned') && !type.decimals;
}

// Les autres fonctions intégrées ne savent pas traiter une date, une heure ou un timestamp
export function refuseDateArguments(s: InterpreterState, name: string, args: any[]): void {
  const date = args.find(isDateTime);
  if (!date) return;
  if (NOT_YET_DATE_BUILTINS.has(name.toLowerCase())) {
    throw new Error(`${name.toUpperCase()} d'une valeur ${date.kind.toUpperCase()} : pas encore supporté par l'interpréteur`);
  }
  throw incompatibleTypes(`${name.toUpperCase()}(${describeValue(date)})`);
}

// *ZEROS / *BLANKS face à une autre valeur : ils prennent sa nature (texte : blancs ou zéros à sa longueur)
export function zeroOrBlankLike(s: InterpreterState, name: string, other: any): any {
  const zeros = name.startsWith('*zero');
  if (typeof other === 'string') return zeros ? '0'.repeat(other.length) : '';
  if (typeof other === 'number') {
    if (!zeros) throw incompatibleTypes(`Comparaison de ${name.toUpperCase()} avec ${describeValue(other)}`);
    return 0;
  }
  if (typeof other === 'boolean') throw new NotSupportedError(`Comparaison de ${name.toUpperCase()} avec un indicateur`);
  return zeros ? 0 : '';
}

// %EDITC : chiffres et décimales viennent du type déclaré de l'argument, connu seulement à l'évaluation
function editcBuiltin(s: InterpreterState, argExprs: ExpressionNode[]): string {
  const value = evaluate(s, argExprs[0]);
  if (typeof value !== 'number') throw incompatibleTypes(`%EDITC(${describeValue(value)})`);
  const type = declaredType(s, argExprs[0]);
  const code = String(argExprs[1].value);
  if (type?.typeName === 'packed' || type?.typeName === 'zoned') {
    return editc(value, type.length ?? 0, type.decimals ?? 0, code);
  }
  if (type?.typeName === 'int' || type?.typeName === 'uns') {
    return editc(value, type.length ?? 10, 0, code);
  }
  throw new NotSupportedError(`%EDITC d'une valeur sans type numérique déclaré (littéral, expression ou flottant)`);
}
