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

  let replaying = false; // vrai de la fin du processus jusqu'à la fin du rejeu (garde anti-concurrence)

  // see : mode « voir » (trace temporaire puis rejeu des écrans dans le panneau 5250)
  let saving = false; // vrai pendant l'enregistrement préalable (évite un second lancement)
  const run = async (see = false) => {
    if (child || replaying || saving) {
      vscode.window.showWarningMessage('Des tests sont déjà en cours');
      return;
    }
    const editor = vscode.window.activeTextEditor;
    if (!editor) {
      vscode.window.showErrorMessage('Aucun fichier ouvert');
      return;
    }
    if (editor.document.isUntitled) {
      vscode.window.showErrorMessage('Enregistrez le fichier avant de lancer les tests');
      return;
    }
    // Les tests lisent les fichiers sur disque : on enregistre d'abord les documents modifiés (source et test)
    saving = true;
    try {
      if (!(await vscode.workspace.saveAll(false))) {
        vscode.window.showErrorMessage("Enregistrement impossible : tests non lancés");
        return;
      }
    } finally {
      saving = false;
    }
    let command;
    let traceDir: string | undefined; // créé seulement une fois le lancement certain, supprimé dans tous les cas
    const cleanup = () => {
      if (traceDir) fs.rmSync(traceDir, { recursive: true, force: true });
      traceDir = undefined;
    };
    try {
      const testFile = findTestFile(editor.document.fileName);
      const env: NodeJS.ProcessEnv = { ...process.env };
      if (see) {
        traceDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rpgle-trace-'));
        env.RPGLE_TRACE_FILE = path.join(traceDir, 'trace.jsonl');
      }
      command = buildTestCommand(testFile, env);
    } catch (e) {
      cleanup();
      vscode.window.showErrorMessage((e as Error).message);
      return;
    }
    const traceFile = traceDir && path.join(traceDir, 'trace.jsonl');
    channel.clear();
    channel.show(true);
    channel.appendLine(`> ${command.cmd} ${command.args.join(' ')}  (${command.cwd})`);
    let proc: ChildProcess;
    try {
      proc = spawn(command.cmd, command.args, { cwd: command.cwd, env: command.env });
    } catch (e) {
      cleanup();
      vscode.window.showErrorMessage(`Impossible de lancer les tests : ${(e as Error).message}`);
      return;
    }
    child = proc;
    let finished = false; // 'error' puis 'close' peuvent survenir tous les deux
    const finish = () => {
      if (finished) return false;
      finished = true;
      child = undefined;
      return true;
    };
    // Rejeu seulement si le processus s'est terminé normalement ; libère le garde et le dossier sur tous les chemins
    const replay = async () => {
      replaying = true;
      try {
        await replayTrace(vscodeContext.extensionUri, readTrace(traceFile!));
      } catch (e) {
        vscode.window.showErrorMessage((e as Error).message);
      } finally {
        replaying = false;
        cleanup();
      }
    };
    proc.stdout!.on('data', d => channel.append(d.toString()));
    proc.stderr!.on('data', d => channel.append(d.toString()));
    proc.on('error', err => {
      if (!finish()) return;
      cleanup();
      vscode.window.showErrorMessage(`Impossible de lancer les tests : ${err.message}`);
    });
    proc.on('close', (code, signal) => {
      if (!finish()) return;
      if (code === 0) vscode.window.showInformationMessage('RPGLE : tests réussis');
      else if (code === null) vscode.window.showErrorMessage(`RPGLE : tests interrompus (signal ${signal})`);
      else vscode.window.showErrorMessage(`RPGLE : tests en échec (code ${code})`);
      if (traceFile && code !== null) void replay();
      else cleanup();
    });
  };

  vscodeContext.subscriptions.push(
    channel,
    vscode.commands.registerCommand('rpgle.test', () => run()),
    vscode.commands.registerCommand('rpgle.testSee', () => run(true)),
    { dispose: () => child?.kill() },
  );
}
