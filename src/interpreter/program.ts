import { executeCommit, endTransaction } from './commitment';
import { executeSorta } from './array-ops';
import { executeClear } from './clear';
import { executeEvalCorr } from './eval-corr';
import { executeReset, rememberGlobals, rememberParameter } from './reset';
import { ASTNode, ProgramNode, FileOperationNode, DataAreaOperationNode, DeallocNode, TestNode, DumpNode, SndMsgNode, DataIntoNode } from '../types';
import { describeValue, defaultValue } from '../datatypes';
import { NotSupportedError } from '../errors';
import { isDateTimeType, kindOf } from '../datetime';
import { executeVariableDeclaration, executeConstantDeclaration, executeDataStructure } from './declarations';
import { declareFile, checkRenamedFormats } from './files/declare';
import { checkDisplayIndds, closeDisplayFiles, declareSubfileVariables, openDisplayFiles } from './screens/declare';
import { executeFileOperation } from './files/operations';
import { executeDataAreaOperation, releaseAreaLocks, writeAutoAreas } from './data-areas';
import { executeDealloc } from './pointer-ops';
import { executeDump, executeTest } from './test-opcode';
import { executeSndMsg } from './snd-msg';
import { executeDataInto } from './data-into';
import { checkFileChanges } from './files/changes';
import { executeAssignment, executeDsply, executeSQL } from './statements';
import { executeIf, executeSelect, executeLoop, executeReturn, executeMonitor } from './control-flow';
import { executeProcedureCall, callProcedure, checkProcedureStubs } from './calls';
import { InterpreterState } from './state';
import { LeaveSignal, IterSignal, ReturnSignal, LeaveSrSignal } from './signals';
import { splitSubroutines, executeSubroutine } from './subroutines';

// Initialise un programme (déclarations, fichiers, *INZSR) sans exécuter son corps ; renvoie les instructions du corps.
// À la fin : finishProgram. Si l'initialisation échoue, l'état est déjà libéré.
export function initProgram(s: InterpreterState, ast: ProgramNode, args: any[]): ASTNode[] {
  if (s.initialized) finishProgram(s, false);   // session callProc précédente non terminée : libérer ses verrous
  s.initialized = false;
  s.psds = undefined;
  s.runtime.reset();
  s.runtime.declareCursors(ast.cursors ?? [], ast.sqlOptions);
  s.runtime.clearOutput();
  s.iterations = 0;
  s.procedures.clear();
  s.prototypes.clear();
  s.files.clear();
  s.dataAreas.clear();
  s.debug = false;
  s.displays.clear();
  s.fileFields.clear();
  s.lastIndicators = { eof: false, found: false, equal: false };
  s.lastError = false;
  s.initialValues.clear();
  s.initializing = false;
  s.parmCounts = [args.length];

  // Déclarer SQLCOD et SQLSTT par défaut
  s.runtime.declareVariable('SQLCOD', 0, { type: 'DataType', typeName: 'int', length: 10 });
  s.runtime.declareVariable('SQLSTT', '00000', { type: 'DataType', typeName: 'char', length: 5 });

  // Indicateurs *INLR et *IN01 à *IN99
  const ind = { type: 'DataType' as const, typeName: 'ind' };
  s.runtime.declareVariable('*inlr', false, ind);
  for (let i = 1; i <= 99; i++) {
    s.runtime.declareVariable(`*in${String(i).padStart(2, '0')}`, false, ind);
  }

  // Paramètres d'entrée du programme (dcl-pi principal), passés par l'appelant
  const parameters = ast.parameters ?? [];
  parameters.forEach((p, i) => {
    if (p.dataType.typeName === 'ds') {
      throw new NotSupportedError(`Paramètre structure de données ${p.name.toUpperCase()} (${p.dataType.like?.kind.toUpperCase()}) du programme principal`);
    }
    const type = p.dataType.typeName;
    // Sur IBM i les octets d'un autre type seraient réinterprétés comme une date
    if (isDateTimeType(type) && args[i] !== undefined && kindOf(args[i]) !== type) {
      throw new Error(`Paramètre ${p.name} : passage d'une valeur ${describeValue(args[i])} à un paramètre ${type.toUpperCase()} : `
        + `pas encore supporté par l'interpréteur`);
    }
    s.runtime.declareVariable(p.name, args[i] === undefined ? defaultValue(p.dataType) : args[i], p.dataType); // paramètre omis : défaut du type
    if (p.isConst) s.runtime.markReadOnly(p.name);
    rememberParameter(s, p.name);
  });

  // Fichiers : avant les autres déclarations, leurs zones sont des variables globales
  for (const declaration of ast.files ?? []) declareFile(s, declaration, parameters);
  checkRenamedFormats(s, ast, parameters);
  if ((ast.files ?? []).length > 0) checkFileChanges(s, ast.body);

  // Première passe : déclarer variables, constantes, procédures
  for (const node of ast.body) {
    if (node.type === 'ControlOptions') {
      s.debug = (node as any).debug === true;
      s.defaultFormats = { date: (node as any).datfmt ?? '*iso', time: (node as any).timfmt ?? '*iso' };
    } else if (node.type === 'VariableDeclaration') {
      executeVariableDeclaration(s, node as any);
    } else if (node.type === 'ConstantDeclaration') {
      executeConstantDeclaration(s, node as any);
    } else if (node.type === 'DataStructure') {
      executeDataStructure(s, node as any);
    } else if (node.type === 'Procedure') {
      s.procedures.set(node.name.toLowerCase(), node);
    } else if (node.type === 'Prototype') {
      s.prototypes.set(node.name.toLowerCase(), node);
    }
  }
  checkProcedureStubs(s);

  let mainline: ASTNode[];
  let returned = false;
  try {
    checkDisplayIndds(s);
    declareSubfileVariables(s);
    openDisplayFiles(s);

    // Les verrous de ce programme sont libérés par finishProgram
    const split = splitSubroutines(ast.body);
    mainline = split.mainline;
    s.subroutines.push(split.subs);
    try {
      if (split.subs.has('*inzsr')) {
        s.initializing = true;
        try {
          executeSubroutine(s, '*inzsr');
        } catch (e) {
          if (!(e instanceof ReturnSignal)) throw e;
          returned = true;   // RETURN dans *INZSR : fin de l'initialisation, corps sauté
        }
        s.initializing = false;
      }
      if (!returned) rememberGlobals(s);
    } catch (e) {
      s.subroutines.pop();
      for (const state of s.files.values()) state.file.release();
      throw e;
    }
  } catch (e) {
    closeDisplayFiles(s, true);   // appel C des seuls fichiers écran ouverts, même en erreur
    throw e;
  }
  return returned ? [] : mainline;
}

// Fin d'un programme : sous-routines, verrous, fichiers écran ouverts (failing : fin sur erreur)
export function finishProgram(s: InterpreterState, failing: boolean): void {
  if (!failing) writeAutoAreas(s);
  releaseAreaLocks(s);
  s.subroutines.pop();
  for (const state of s.files.values()) state.file.release();
  closeDisplayFiles(s, failing);
  endTransaction(s, failing);
  s.initialized = false;
}

// Exécute un programme avec ses paramètres d'entrée ; renvoie leurs valeurs finales
export function runProgram(s: InterpreterState, ast: ProgramNode, args: any[]): any[] {
  const mainline = initProgram(s, ast, args);
  let failing = false;
  try {
    try {
      for (const node of mainline) {
        if (node.type !== 'VariableDeclaration' &&
            node.type !== 'ConstantDeclaration' &&
            node.type !== 'DataStructure' &&
            node.type !== 'Procedure') {
          executeNode(s, node);
        }
      }
    } catch (e) {
      if (e instanceof LeaveSignal) throw new Error('LEAVE en dehors d\'une boucle');
      if (e instanceof IterSignal) throw new Error('ITER en dehors d\'une boucle');
      if (!(e instanceof ReturnSignal)) throw e;
    }
  } catch (e) {
    failing = true;
    throw e;
  } finally {
    finishProgram(s, failing);
  }
  return (ast.parameters ?? []).map(p => s.runtime.lookup(p.name));
}

// Appelle une procédure du programme sans exécuter son corps ; le programme est initialisé au premier appel
export function callProcFromTest(s: InterpreterState, ast: ProgramNode, name: string, args: any[]): { value: any; params: any[] } {
  if (!s.initialized) {
    initProgram(s, ast, []);
    s.initialized = true;
  }
  if (!s.procedures.has(name.toLowerCase())) throw new Error(`Procédure non trouvée: ${name}`);
  // Arguments déjà évalués : variables globales temporaires passées comme identifiants,
  // pour réutiliser les contrôles et le retour par référence de callProcedure
  const params = s.procedures.get(name.toLowerCase())?.parameters ?? [];
  params.forEach((p, i) => {
    if (i < args.length && p.dataType.typeName === 'ds') {
      throw new NotSupportedError(`Paramètre structure de données ${p.name.toUpperCase()} (${p.dataType.like?.kind.toUpperCase()}) de la procédure ${name} : pas encore supporté par callProc`);
    }
  });
  // Un trou parmi les arguments passés : seul *OMIT le permettrait, non supporté
  args.forEach((v, i) => {
    if (v === undefined) {
      throw new Error(`Paramètre ${(params[i]?.name ?? `#${i + 1}`).toUpperCase()} de la procédure ${name} non passé : seuls les derniers paramètres options(*nopass) peuvent être omis`);
    }
  });
  // Préfixe « * » : un nom que RPG ne peut pas écrire, donc sans collision avec une globale du programme
  const names = args.map((_, i) => `*proc_arg${i}`);
  try {
    args.forEach((v, i) => s.runtime.declareVariable(names[i], v, params[i]?.dataType));
    const exprs = names.map(n => ({ type: 'Expression' as const, valueType: 'identifier' as const, value: n }));
    const value = callProcedure(s, name, exprs);
    return { value, params: params.map((_, i) => i < args.length ? s.runtime.lookup(names[i]) : undefined) };
  } catch (e) {
    // L'erreur nomme le paramètre de la procédure, pas la variable temporaire
    if (e instanceof Error) {
      const err = e;
      err.message = err.message.replace(/\*proc_arg(\d+)/g, (m, i) => params[Number(i)]?.name ?? m);
    }
    throw e;
  } finally {
    names.forEach(n => s.runtime.removeGlobal(n));
  }
}

export function executeBlock(s: InterpreterState, statements: ASTNode[]): void {
  for (const stmt of statements) {
    executeNode(s, stmt);
  }
}

export function executeNode(s: InterpreterState, node: ASTNode): any {
  switch (node.type) {
    case 'Assignment':
      return executeAssignment(s, node as any);
    case 'IfStatement':
      return executeIf(s, node as any);
    case 'SelectStatement':
      return executeSelect(s, node as any);
    case 'LoopStatement':
      return executeLoop(s, node as any);
    case 'EvalCorr':
      return executeEvalCorr(s, node);
    case 'Clear':
      return executeClear(s, node as any);
    case 'Reset':
      return executeReset(s, node as any);
    case 'Sorta':
      return executeSorta(s, node as any);
    case 'ProcedureCall':
      return executeProcedureCall(s, node as any);
    case 'Return':
      return executeReturn(s, node as any);
    case 'Monitor':
      return executeMonitor(s, node as any);
    case 'DataStructure':
      return executeDataStructure(s, node as any);
    case 'VariableDeclaration':
      return executeVariableDeclaration(s, node as any);
    case 'ConstantDeclaration':
      return executeConstantDeclaration(s, node as any);
    case 'FileOperation':
      return executeFileOperation(s, node as FileOperationNode);
    case 'DataInto':
      return executeDataInto(s, node as DataIntoNode);
    case 'SndMsg':
      return executeSndMsg(s, node as SndMsgNode);
    case 'Dump':
      return executeDump(s, node as DumpNode);
    case 'Test':
      return executeTest(s, node as TestNode);
    case 'Dealloc':
      return executeDealloc(s, node as DeallocNode);
    case 'DataAreaOperation':
      return executeDataAreaOperation(s, node as DataAreaOperationNode);
    case 'Dsply':
      return executeDsply(s, node as any);
    case 'SQL':
      return executeSQL(s, node as any);
    case 'Prototype':
      // Prototype local à une procédure
      s.prototypes.set(node.name.toLowerCase(), node);
      return;
    case 'Commit':
      return executeCommit(s, node as any);
    case 'Exsr':
      return executeSubroutine(s, (node as any).name);
    case 'Leavesr':
      throw new LeaveSrSignal();
    case 'Leave':
      throw new LeaveSignal();
    case 'Iter':
      throw new IterSignal();
    default:
      return;
  }
}
