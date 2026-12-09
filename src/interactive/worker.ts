// Point d'entrée du worker : exécute le programme, relaie sortie et écrans vers l'hôte
import * as path from 'path';
import { parentPort, workerData } from 'worker_threads';
import { Lexer } from '../lexer';
import { Parser } from '../parser';
import { Interpreter } from '../interpreter';
import { loadContextFromFolder } from '../context';
import { folderProgramResolver } from '../sources';
import { ScreenSimulator } from '../screens/simulator';
import type { SessionStart, WorkerMessage } from './messages';
import { PanelTerminal } from './panel-terminal';

const post = (message: WorkerMessage): void => parentPort!.postMessage(message);

function run(start: SessionStart): void {
  try {
    const context = loadContextFromFolder(start.contextPath);
    const lexerOptions = start.documentPath
      ? { path: start.documentPath, rpgppopt: start.rpgppopt }
      : { resolveCopy: () => undefined, rpgppopt: start.rpgppopt };
    const ast = new Parser(new Lexer(start.source, lexerOptions).tokenize()).parse();
    const terminal = new PanelTerminal(start.replyBuffer, post);
    new Interpreter(context, {
      resolveProgram: start.documentPath ? folderProgramResolver(path.dirname(start.documentPath)) : undefined,
      rpgppopt: start.rpgppopt,
      jobContext: start.documentPath ? { programName: path.basename(start.documentPath) } : undefined,
      onOutput: line => post({ type: 'output', line }),
      screens: (file, definition, clock) => new ScreenSimulator(file, definition, terminal, clock),
    }).execute(ast);
    post({ type: 'done' });
  } catch (error: any) {
    post({ type: 'error', message: error.message });
  }
}

run(workerData as SessionStart);
