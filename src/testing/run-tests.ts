import * as vscode from 'vscode';
import { spawn, ChildProcess } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { findTestFile, buildTestCommand } from './locate';
import { readTrace } from './trace-read';
import { replayTrace } from './replay';

export function registerTestCommand(vscodeContext: vscode.ExtensionContext): void {
  const channel = vscode.window.createOutputChannel('RPGLE Tests');
  let child: ChildProcess | undefined;

  // onEnd : crochet du mode « voir » ; env : variables ajoutées au processus de test
  const run = (extraEnv: NodeJS.ProcessEnv = {}, onEnd?: (code: number | null) => void) => {
    if (child) {
      vscode.window.showWarningMessage('Des tests sont déjà en cours');
      return;
    }
    const editor = vscode.window.activeTextEditor;
    if (!editor) {
      vscode.window.showErrorMessage('Aucun fichier ouvert');
      return;
    }
    let command;
    try {
      command = buildTestCommand(findTestFile(editor.document.fileName), { ...process.env, ...extraEnv });
    } catch (e) {
      vscode.window.showErrorMessage((e as Error).message);
      return;
    }
    channel.clear();
    channel.show(true);
    channel.appendLine(`> ${command.cmd} ${command.args.join(' ')}  (${command.cwd})`);
    const proc = spawn(command.cmd, command.args, { cwd: command.cwd, env: command.env });
    child = proc;
    let finished = false; // 'error' puis 'close' peuvent survenir tous les deux
    const finish = () => {
      if (finished) return false;
      finished = true;
      child = undefined;
      return true;
    };
    proc.stdout.on('data', d => channel.append(d.toString()));
    proc.stderr.on('data', d => channel.append(d.toString()));
    proc.on('error', err => {
      if (finish()) {
        vscode.window.showErrorMessage(`Impossible de lancer les tests : ${err.message}`);
        onEnd?.(null);
      }
    });
    proc.on('close', (code, signal) => {
      if (!finish()) return;
      onEnd?.(code);
      if (code === 0) vscode.window.showInformationMessage('RPGLE : tests réussis');
      else if (code === null) vscode.window.showErrorMessage(`RPGLE : tests interrompus (signal ${signal})`);
      else vscode.window.showErrorMessage(`RPGLE : tests en échec (code ${code})`);
    });
  };

  vscodeContext.subscriptions.push(
    channel,
    vscode.commands.registerCommand('rpgle.test', () => run()),
    vscode.commands.registerCommand('rpgle.testSee', () => {
      const trace = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'rpgle-trace-')), 'trace.jsonl');
      run({ RPGLE_TRACE_FILE: trace }, async () => {
        try {
          await replayTrace(vscodeContext.extensionUri, readTrace(trace));
        } catch (e) {
          vscode.window.showErrorMessage((e as Error).message);
        } finally {
          fs.rmSync(path.dirname(trace), { recursive: true, force: true });
        }
      });
    }),
    { dispose: () => child?.kill() },
  );
}
