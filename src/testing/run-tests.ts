import * as vscode from 'vscode';
import { spawn } from 'child_process';
import { findTestFile, buildTestCommand } from './locate';

export function registerTestCommand(vscodeContext: vscode.ExtensionContext): void {
  const channel = vscode.window.createOutputChannel('RPGLE Tests');
  vscodeContext.subscriptions.push(channel, vscode.commands.registerCommand('rpgle.test', () => runTests(channel)));
}

function runTests(channel: vscode.OutputChannel): void {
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
  const shell = process.platform === 'win32'; // npx.cmd exige un shell
  const args = shell ? command.args.map(a => `"${a}"`) : command.args;
  channel.clear();
  channel.show(true);
  channel.appendLine(`> ${command.cmd} ${args.join(' ')}  (${command.cwd})`);
  const child = spawn(command.cmd, args, { cwd: command.cwd, env: command.env, shell });
  child.stdout.on('data', d => channel.append(d.toString()));
  child.stderr.on('data', d => channel.append(d.toString()));
  child.on('error', err => vscode.window.showErrorMessage(`Impossible de lancer les tests : ${err.message}`));
  child.on('close', code => {
    if (code === 0) vscode.window.showInformationMessage('RPGLE : tests réussis');
    else vscode.window.showErrorMessage(`RPGLE : tests en échec (code ${code})`);
  });
}
