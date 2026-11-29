import * as vscode from 'vscode';
import { spawn, ChildProcess } from 'child_process';
import { findTestFile, buildTestCommand } from './locate';

export function registerTestCommand(vscodeContext: vscode.ExtensionContext): void {
  const channel = vscode.window.createOutputChannel('RPGLE Tests');
  let child: ChildProcess | undefined;

  const run = () => {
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
      command = buildTestCommand(findTestFile(editor.document.fileName));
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
      if (finish()) vscode.window.showErrorMessage(`Impossible de lancer les tests : ${err.message}`);
    });
    proc.on('close', (code, signal) => {
      if (!finish()) return;
      if (code === 0) vscode.window.showInformationMessage('RPGLE : tests réussis');
      else if (code === null) vscode.window.showErrorMessage(`RPGLE : tests interrompus (signal ${signal})`);
      else vscode.window.showErrorMessage(`RPGLE : tests en échec (code ${code})`);
    });
  };

  vscodeContext.subscriptions.push(
    channel,
    vscode.commands.registerCommand('rpgle.test', run),
    { dispose: () => child?.kill() },
  );
}
