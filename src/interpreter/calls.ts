import { ProgramNode, ProcedureNode, ExpressionNode, PrototypeNode, ParameterNode, DataTypeNode } from '../types';
import { MockCase, ProcedureStub } from '../context';
import { coerce, describeType, sameDeclaredType } from '../datatypes';
import { isDateTime } from '../datetime';
import { Lexer } from '../lexer';
import { Parser } from '../parser';
import { RpgError, NotSupportedError, STATUS_CALL_FAILED, STATUS_CALL_NOT_FOUND, incompatibleTypes } from '../errors';
import { fromMock, valueFor } from './declarations';
import { runProgram, executeBlock } from './program';
import { refreshPsds } from './psds';
import { assignTo } from './statements';
import { DEFAULT_MAX_CALL_DEPTH, InterpreterState } from './state';
import { splitSubroutines } from './subroutines';
import { checkAliasedArguments } from './alias-check';
import { DsArgument, checkDsParameters, copyBackDs, declareDsParameter, dsArgument } from './ds-params';
import { returnsDs, DsReturn } from './ds-return';
import { LeaveSignal, IterSignal, ReturnSignal } from './signals';
import { rememberParameter } from './reset';
import { declareLocalFile, bindFileParameter } from './files/declare';
import { checkFileChanges } from './files/changes';
import { callThroughPointer } from './proc-pointers';

// Appelle une procédure utilisateur, sinon une procédure du runtime.
// Les arguments restent des expressions : un paramètre passé par référence
// (ni CONST ni VALUE) dont l'argument est une variable est recopié chez l'appelant.
// Procédure externe avec paramètre LIKEDS / LIKEREC : pas encore exécutable
function refuseDsParameters(name: string, params: ParameterNode[]): void {
  const file = params.find(p => p.likefile);
  if (file) throw new NotSupportedError(`Paramètre fichier ${file.name.toUpperCase()} LIKEFILE(${file.likefile}) de ${name} : passage de fichier à un programme ou une procédure externe non simulé`);
  const param = params.find(p => p.dataType.typeName === 'ds');
  if (param) throw new NotSupportedError(`Paramètre structure de données ${param.name.toUpperCase()} (${param.dataType.like?.kind.toUpperCase()}) de ${name}`);
}

function stubOf(s: InterpreterState, name: string): ProcedureStub | undefined {
  const stubs = s.context.procedureStubs ?? {};
  const key = Object.keys(stubs).find(k => k.toLowerCase() === name.toLowerCase());
  return key === undefined ? undefined : stubs[key];
}

// Un bouchon doit viser une procédure du programme
export function checkProcedureStubs(s: InterpreterState): void {
  for (const name of Object.keys(s.context.procedureStubs ?? {})) {
    if (!s.procedures.has(name.toLowerCase())) {
      throw new Error(`Bouchon de procédure ${name.toUpperCase()} : aucune procédure de ce nom dans le programme`);
    }
  }
}

// Appel d'une procédure bouchonnée : mêmes contrôles d'arguments que la vraie, le bouchon remplace le corps.
// Il reçoit { PARAMÈTRE: valeur } ; ce qu'il modifie d'un paramètre par référence revient à l'appelant.
function callStub(s: InterpreterState, proc: ProcedureNode, stub: ProcedureStub, argExprs: ExpressionNode[]): any {
  const params = proc.parameters;
  if (returnsDs(proc.returnType)) throw new NotSupportedError(`Bouchon de ${proc.name} : procédure qui renvoie une structure de données non supporté`);
  const unsupported = params.find(p => p.dataType.typeName === 'ds' || p.likefile);
  if (unsupported) throw new NotSupportedError(`Bouchon de ${proc.name} : paramètre ${unsupported.name.toUpperCase()} ${unsupported.likefile ? 'fichier' : 'structure de données'} non supporté`);
  checkArgumentCount(s, proc.name, params, argExprs.length);
  checkReferenceArguments(s, params, argExprs);
  checkAliasedArguments(proc.name, params, argExprs);
  const values = argExprs.map((arg, i) => coerce(valueFor(s, arg, params[i].dataType, params[i].name), params[i].dataType, params[i].name));
  s.procedureCalls.push({ procedure: proc.name, args: values.map((value, i) => ({ name: params[i].name, value })) });
  const given: { [name: string]: any } = {};
  values.forEach((value, i) => { given[params[i].name.toUpperCase()] = value; });
  const passed = { ...given };
  const result = stub(passed);
  argExprs.forEach((arg, i) => {
    const p = params[i];
    if (p.isConst || p.byValue || arg.valueType !== 'identifier') return;
    const value = passed[p.name.toUpperCase()];
    if (value !== given[p.name.toUpperCase()]) assignTo(s, arg.value, coerce(value, p.dataType, p.name));
  });
  if (!proc.returnType) {
    if (result !== undefined) throw new Error(`Bouchon de ${proc.name} : la procédure ne renvoie pas de valeur, le bouchon ne doit rien renvoyer`);
    return undefined;
  }
  if (result === undefined) throw new Error(`Bouchon de ${proc.name} : la procédure renvoie une valeur, le bouchon doit en renvoyer une`);
  return coerce(result, proc.returnType, proc.name);
}

const coerceReturn = (value: any, proc: ProcedureNode): any => value instanceof DsReturn ? value : coerce(value, proc.returnType, proc.name);

export function callProcedure(s: InterpreterState, name: string, argExprs: ExpressionNode[]): any {
  const proc = s.procedures.get(name.toLowerCase());
  if (!proc) {
    // Pas de procédure interne : programme ou procédure externe déclaré par dcl-pr
    const prototype = s.prototypes.get(name.toLowerCase());
    if (prototype) return callExternal(s, prototype, argExprs);
    throw new Error(`Procédure non trouvée: ${name}`);
  }

  const params = proc.parameters;
  const stub = stubOf(s, proc.name);
  if (stub) return callStub(s, proc, stub, argExprs);
  checkDsParameters(proc.name, params);
  checkArgumentCount(s, proc.name, params, argExprs.length);
  checkReferenceArguments(s, params, argExprs);
  checkAliasedArguments(proc.name, params, argExprs);
  if (s.runtime.callDepth >= s.maxCallDepth) {
    throw new Error(`Profondeur de récursion maximale (${s.maxCallDepth}) atteinte dans ${proc.name}`);
  }

  // Paramètres DS : disposition et valeurs lues chez l'appelant, avant l'ouverture du cadre
  const dsArgs: (DsArgument | undefined)[] = argExprs.map((arg, i) => params[i].dataType.typeName === 'ds' ? dsArgument(s, params[i], arg) : undefined);
  const args = argExprs.map((arg, i) => dsArgs[i] || params[i].likefile ? undefined : valueFor(s, arg, params[i].dataType, params[i].name));
  const byReference = params.map((p, i) =>
    i < argExprs.length && !p.isConst && !p.byValue && !p.likefile && argExprs[i].valueType === 'identifier');

  let returnValue: any;
  const outValues: any[] = [];
  const { mainline, subs } = splitSubroutines(proc.body);
  s.subroutines.push(subs);
  s.runtime.pushFrame(proc.name);
  s.routines.push(proc.name);
  refreshPsds(s, ['routine']);
  s.parmCounts.push(argExprs.length);
  s.returnTypes.push(proc.returnType);
  const closeLocal: (() => void)[] = [];
  try {
    params.forEach((p, i) => {
      if (p.likefile) closeLocal.push(bindFileParameter(s, proc.name, p, argExprs[i] as ExpressionNode | undefined));
      else if (dsArgs[i]) declareDsParameter(s, p, dsArgs[i]!);
      else s.runtime.declareVariable(p.name, args[i], p.dataType);
      if (p.likefile) return;
      if (p.isConst) s.runtime.markReadOnly(p.name);
      rememberParameter(s, p.name);
    });
    for (const declaration of proc.files ?? []) closeLocal.push(declareLocalFile(s, declaration));
    if (closeLocal.length > 0) checkFileChanges(s, proc.body);
    let failure: { error: unknown } | undefined;
    try {
      executeBlock(s, mainline);
    } catch (e) {
      if (e instanceof LeaveSignal) failure = { error: new Error(`LEAVE en dehors d'une boucle dans ${proc.name}`) };
      else if (e instanceof IterSignal) failure = { error: new Error(`ITER en dehors d'une boucle dans ${proc.name}`) };
      else if (!(e instanceof ReturnSignal)) failure = { error: e };
      else returnValue = coerceReturn(e.value, proc);
    }
    if (proc.onExit) returnValue = runOnExit(s, proc, failure, returnValue);
    else if (failure) throw failure.error;
    params.forEach((p, i) => {
      if (byReference[i]) outValues[i] = dsArgs[i] ? { ...s.runtime.getVariable(p.name) } : s.runtime.getVariable(p.name);
    });
  } finally {
    closeLocal.forEach(close => close());
    s.subroutines.pop();
    s.returnTypes.pop();
    s.runtime.popFrame();
    s.routines.pop();
    refreshPsds(s, ['routine']);
    s.parmCounts.pop();
  }

  byReference.forEach((isRef, i) => {
    if (!isRef) return;
    if (dsArgs[i]) copyBackDs(s, dsArgs[i]!, outValues[i]);
    else assignTo(s, argExprs[i].value, outValues[i]);
  });
  return returnValue;
}

export function declaredType(s: InterpreterState, expr: ExpressionNode | undefined): DataTypeNode | undefined {
  if (expr?.valueType === 'identifier') return s.runtime.getType(expr.value);
  if (expr?.valueType === 'element') {
    return s.runtime.getType(expr.value.field ? `${expr.value.name}.${expr.value.field}` : expr.value.name);
  }
  if (expr?.valueType === 'call') {
    const name = expr.value.name.toLowerCase();
    return (s.procedures.get(name) ?? s.prototypes.get(name))?.returnType;
  }
  // %DEC(x : p : d) et %DECH(x : p : d) sont de type packed(p : d)
  if (expr?.valueType === 'builtin' && ['%dec', '%dech'].includes(expr.value.name.toLowerCase())) {
    const [p, d] = (expr.value.args ?? []).slice(1);
    if (p?.valueType === 'number' && d?.valueType === 'number') {
      return { typeName: 'packed', length: Number(p.value), decimals: Number(d.value) } as DataTypeNode;
    }
  }
  return undefined;
}

// Un paramètre par référence (ni CONST ni VALUE) exige une variable modifiable du même type exact : le compilateur
// IBM i refuse un littéral, une expression, une constante, un paramètre CONST ou une variable d'un autre type
export function checkReferenceArguments(s: InterpreterState, params: ParameterNode[], argExprs: ExpressionNode[]): void {
  argExprs.forEach((arg, i) => {
    const param = params[i];
    if (!param || param.isConst || param.byValue || param.likefile) return;
    const what = `passée à un paramètre modifiable ${param.name}`;
    if (arg.valueType === 'element') {
      throw new NotSupportedError(`Élément de tableau ${arg.value.name.toUpperCase()}(…) ${what} : passage par référence d'un élément non simulé`);
    }
    if (arg.valueType !== 'identifier') {
      // Un indicateur *INxx est une variable : l'évaluation le traite comme avant
      if (arg.valueType === 'special' && /^\*in(lr|\d\d)$/.test(arg.value)) return;
      throw incompatibleTypes(`Valeur ou expression ${what}`);
    }
    const name = String(arg.value);
    const owner = name.split('.')[0]; // d.x : la structure de données porte le nom visible
    if (!s.runtime.hasVariable(owner)) {
      try {
        s.runtime.getConstant(name);
      } catch {
        return; // Ni variable ni constante : l'évaluation signalera l'erreur
      }
      throw incompatibleTypes(`Constante ${name} ${what}`);
    }
    if (s.runtime.isReadOnly(owner)) throw incompatibleTypes(`Paramètre CONST ${name} ${what}`);
    const declared = s.runtime.getType(name);
    if (declared && !sameDeclaredType(declared, param.dataType)) {
      throw incompatibleTypes(`Variable ${name} ${describeType(declared)} ${what} ${describeType(param.dataType)}`);
    }
  });
}

export function checkArgumentCount(s: InterpreterState, name: string, params: ParameterNode[], count: number): void {
  const required = params.filter(p => !p.options.includes('*nopass')).length;
  if (count < required || count > params.length) {
    const expected = required === params.length ? `${required}` : `${required} à ${params.length}`;
    throw new Error(`Nombre de paramètres incorrect pour ${name} : ${count} reçu(s), ${expected} attendu(s)`);
  }
}

// Appel d'un programme (EXTPGM) ou d'une procédure externe, simulé par le bouchon
// de context/programs.json. Sans bouchon : erreur 00211, comme un programme introuvable.
export function callExternal(s: InterpreterState, proto: PrototypeNode, argExprs: ExpressionNode[]): any {
  if (proto.externalPointer) return callThroughPointer(s, proto, argExprs);
  const target = proto.externalName.toUpperCase();
  const what = proto.kind === 'program' ? 'Programme' : 'Procédure externe';
  refuseDsParameters(proto.name, proto.parameters);
  checkArgumentCount(s, proto.name, proto.parameters, argExprs.length);
  checkReferenceArguments(s, proto.parameters, argExprs);

  const args = argExprs.map((arg, i) => coerce(valueFor(s, arg, proto.parameters[i].dataType, proto.parameters[i].name), proto.parameters[i].dataType, proto.parameters[i].name));
  const describe = (v: any) => (typeof v === 'string' ? `'${v.trimEnd()}'` : String(v));
  const callText = proto.parameters
    .slice(0, args.length)
    .map((p, i) => `${p.name}=${describe(args[i])}`)
    .join(', ');

  const mockName = Object.keys(s.context.programs).find(n => n.toUpperCase() === target);
  const mock = mockName !== undefined ? s.context.programs[mockName] : undefined;
  if (!mock) {
    // Sans bouchon, un programme dont le source est disponible est exécuté
    const program = proto.kind === 'program' ? s.options.resolveProgram?.(target) : undefined;
    if (program) return callSourceProgram(s, proto, target, program, argExprs, args, callText);
    const hint = proto.kind === 'program'
      ? `placez ${target}.rpgle à côté du programme appelant ou ajoutez son bouchon dans context/programs.json`
      : 'ajoutez son bouchon dans context/programs.json';
    throw new RpgError(STATUS_CALL_NOT_FOUND, `${what} ${target} introuvable : ${hint} (RNX0211)`);
  }
  s.mockCalls.push({ program: target, args: proto.parameters.slice(0, args.length).map((p, i) => ({ name: p.name, value: args[i] })) });
  s.runtime.addOutput(`[APPEL] ${target}(${callText}) (bouchon)`);

  const paramIndex = (paramName: string) => {
    const index = proto.parameters.findIndex(p => p.name.toLowerCase() === paramName.toLowerCase());
    if (index < 0) throw new Error(`Bouchon ${target} : paramètre '${paramName}' inconnu dans le prototype ${proto.name}`);
    return index;
  };
  const sameValue = (actual: any, expected: any) =>
    typeof actual === 'string' ? actual.trimEnd() === String(expected).trimEnd()
      : isDateTime(actual) ? String(actual) === String(expected)
      : actual === expected;

  const matching = mock.calls.find((c: MockCase) =>
    Object.entries(c.when ?? {}).every(([paramName, expected]) => sameValue(args[paramIndex(paramName)], expected)));
  if (!matching) {
    throw new Error(`Bouchon ${target} : aucun cas ne correspond à l'appel (${callText})`);
  }

  if (matching.error !== undefined) {
    throw new RpgError(STATUS_CALL_FAILED, `${what} ${target} en échec : ${matching.error} (RNX0202)`);
  }
  for (const [paramName, value] of Object.entries(matching.set ?? {})) {
    const index = paramIndex(paramName);
    const param = proto.parameters[index];
    if (param.isConst || param.byValue) {
      throw new Error(`Bouchon ${target} : le paramètre ${param.name} est ${param.isConst ? 'CONST' : 'VALUE'}, il ne peut pas être renvoyé`);
    }
    const arg = argExprs[index];
    if (!arg || arg.valueType !== 'identifier') {
      throw new Error(`Bouchon ${target} : le paramètre ${param.name} doit recevoir une variable pour être renvoyé`);
    }
    assignTo(s, arg.value, coerce(fromMock(value, param.dataType, `Bouchon ${target}`), param.dataType, param.name));
  }
  return coerce(fromMock(matching.return, proto.returnType, `Bouchon ${target}`), proto.returnType, proto.name);
}

// Exécute le source d'un programme appelé, avec ses propres variables globales.
// Paramètres passés par référence ; une erreur RPG non interceptée remonte en 00202.
export function callSourceProgram(s: InterpreterState, proto: PrototypeNode, target: string, program: { source: string; path?: string },
                                  argExprs: ExpressionNode[], args: any[], callText: string): void {
  if (s.programDepth >= (s.options.maxCallDepth ?? DEFAULT_MAX_CALL_DEPTH)) {
    throw new Error(`Profondeur maximale d'appels de programmes atteinte en appelant ${target}`);
  }
  s.runtime.addOutput(`[APPEL] ${target}(${callText}) (source ${program.path ?? target})`);

  let ast: ProgramNode;
  try {
    ast = new Parser(new Lexer(program.source, { path: program.path, resolveCopy: s.options.resolveCopy, rpgppopt: s.options.rpgppopt }).tokenize()).parse();
  } catch (e: any) {
    throw new Error(`${target} (${program.path ?? 'source'}) : ${e.message}`);
  }

  const callee = new InterpreterState(s.context, s.options);
  callee.programDepth = s.programDepth + 1;
  callee.programName = target;
  callee.runtime.onOutput = line => s.runtime.addOutput(line);   // sortie du programme appelé : directement dans celle de l'appelant, au fil de l'eau
  let finalValues: any[];
  try {
    finalValues = runProgram(callee, ast, args);
  } catch (e) {
    if (e instanceof RpgError) {
      throw new RpgError(STATUS_CALL_FAILED, `Programme ${target} en échec : ${e.message} (RNX0202)`);
    }
    throw e;
  }

  proto.parameters.forEach((param, i) => {
    const arg = argExprs[i];
    if (i < finalValues.length && !param.isConst && !param.byValue && arg?.valueType === 'identifier') {
      assignTo(s, arg.value, coerce(finalValues[i], param.dataType, param.name));
    }
  });
}

export function executeProcedureCall(s: InterpreterState, node: any): void {
  return callProcedure(s, node.name, node.args);
}

// ON-EXIT : exécuté une fois à chaque fin de procédure, dans son cadre. Fin normale : un RETURN ou une erreur de la section
// remplace le résultat ; fin anormale : la section ne change rien, l'erreur d'origine continue.
function runOnExit(s: InterpreterState, proc: ProcedureNode, failure: { error: unknown } | undefined, returnValue: any): any {
  const { indicator, body } = proc.onExit!;
  if (indicator) s.runtime.setVariable(indicator, failure !== undefined);
  try {
    executeBlock(s, body);
  } catch (e) {
    if (!failure) {
      if (!(e instanceof ReturnSignal)) throw e;
      returnValue = coerceReturn(e.value, proc);
    }
  }
  if (failure) throw failure.error;
  return returnValue;
}
