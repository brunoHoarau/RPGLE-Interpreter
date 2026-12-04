import { ProgramNode } from '../types';
import { ExecutionContext } from '../context';
import { InterpreterOptions, InterpreterState } from './state';
import { runProgram, callProcFromTest, finishProgram } from './program';

export { InterpreterOptions, JobContext } from './state';

export class Interpreter {
  private state: InterpreterState;

  constructor(context?: ExecutionContext, options: InterpreterOptions = {}) {
    this.state = new InterpreterState(context, options);
  }

  // Exécution en cours (lu par les tests)
  get runtime() {
    return this.state.runtime;
  }

  // Journal des appels de bouchons, dans l'ordre chronologique
  get mockCalls() {
    return this.state.mockCalls;
  }

  // Journal des appels de procédures bouchonnées (context.procedureStubs)
  get procedureCalls() {
    return this.state.procedureCalls;
  }

  // Tables du contexte, modifiées en place par les écritures
  get tables(): ExecutionContext['tables'] {
    return this.state.context.tables;
  }

  // Appelle un programme avec des paramètres ; renvoie leurs valeurs finales
  call(ast: ProgramNode, args: any[]): any[] {
    return runProgram(this.state, ast, args);
  }

  // Vrai une fois le programme initialisé par un premier callProc
  get initialized(): boolean {
    return this.state.initialized;
  }

  // Appelle une procédure sans exécuter le corps du programme (initialisé au premier appel) ;
  // params : valeur finale de chaque paramètre. Appeler finish après le dernier appel.

  callProc(ast: ProgramNode, name: string, args: any[]): { value: any; params: any[] } {
    return callProcFromTest(this.state, ast, name, args);
  }

  // Libère les verrous et ferme les fichiers écran ouverts par callProc ; idempotent
  finish(): void {
    if (this.state.initialized) finishProgram(this.state, false);
  }

  execute(ast: ProgramNode): string[] {
    const parameters = ast.parameters ?? [];
    if (parameters.length > 0) {
      throw new Error(`Ce programme attend des paramètres d'entrée (${parameters.map(p => p.name).join(', ')}) : `
        + `exécutez le programme qui l'appelle`);
    }
    runProgram(this.state, ast, []);
    return this.state.runtime.getOutput();
  }
}
