import * as vscode from 'vscode';
import * as fs from 'fs';
import * as path from 'path';
import { Lexer, LexerOptions } from './lexer';
import { Parser } from './parser';
import { loadContextFromFolder } from './context';
import { findContextFolder } from './context-folder';
import { PanelHost, PanelEvents } from './interactive/panel-host';
import { Session, startSession } from './interactive/session';
import { registerTestCommand } from './testing/run-tests';

export function activate(vscodeContext: vscode.ExtensionContext) {
  const output = vscode.window.createOutputChannel('RPGLE Output');
  const diagnostics = vscode.languages.createDiagnosticCollection('rpgle');
  vscodeContext.subscriptions.push(output, diagnostics);
  registerTestCommand(vscodeContext);

  // ==========================================
  // 1. COMMANDE : Exécuter le code RPGLE (dans un worker ; les écrans s'affichent dans le panneau 5250)
  // ==========================================
  let panel: PanelHost | undefined;
  let current: { session: Session; waiting: boolean } | undefined;

  const stopCurrent = () => current?.session.stop();

  vscodeContext.subscriptions.push(
    vscode.commands.registerCommand('rpgle.stop', stopCurrent),
    // Touches F1-F12 du panneau 5250 : VS Code les transmet aussi à ses raccourcis (palette, débogage...) ; le panneau les traite lui-même
    vscode.commands.registerCommand('rpgle.panelKey', () => undefined),
    { dispose: () => { stopCurrent(); panel?.dispose(); } },
  );

  vscodeContext.subscriptions.push(vscode.commands.registerCommand('rpgle.execute', () => {
    const editor = vscode.window.activeTextEditor;
    if (!editor) {
      vscode.window.showErrorMessage('Aucun fichier ouvert');
      return;
    }
    const previous = current;
    current = undefined;   // l'ancienne session ne signale plus rien : elle est remplacée
    previous?.session.stop();

    output.clear();
    output.appendLine('=== Exécution RPGLE ===');
    output.appendLine(`Extension : ${vscodeContext.extensionPath} (compilée le ${fs.statSync(__filename).mtime.toISOString().slice(0, 16).replace('T', ' ')})`);
    output.show(true);

    try {
      const contextPath = contextFolderOf(editor.document);
      const execContext = loadContextFromFolder(contextPath);   // aussi lu par le worker ; ici pour signaler un contexte invalide
      const tables = Object.keys(execContext.tables);
      const mocks = Object.keys(execContext.programs);
      const screens = Object.keys(execContext.displays);
      output.appendLine(tables.length + mocks.length + screens.length > 0
        ? `Contexte : ${contextPath} (tables : ${tables.join(', ') || 'aucune'} ; bouchons : ${mocks.join(', ') || 'aucun'} ; écrans : ${screens.join(', ') || 'aucun'})`
        : `Contexte : ni tables.json, programs.json, displays.json ni *.dspf dans ${contextPath}`);

      for (const warning of execContext.warnings ?? []) output.appendLine(`Avertissement : ${warning}`);

      const run = { waiting: false } as { session: Session; waiting: boolean };
      const live = () => current === run;
      const events: PanelEvents = {
        onInput: input => { if (live()) { run.waiting = false; run.session.answer(input); } },
        onStop: () => { if (live()) run.session.stop(); },
        onClosed: () => { if (live() && run.waiting) run.session.close(); },   // panneau fermé pendant une attente : arrêt en erreur
      };
      const finish = (kind: 'done' | 'error', text: string) => {
        if (live()) current = undefined;
        panel?.send({ type: 'status', kind, text });
      };
      run.session = startSession({
        source: editor.document.getText(),
        documentPath: editor.document.uri.scheme === 'file' ? editor.document.uri.fsPath : undefined,
        contextPath,
        rpgppopt: rpgppoptSetting(),
      }, {
        onOutput: line => { if (live()) output.appendLine(line); },
        onScreen: ({ kind, screen }) => {
          if (!live()) return;
          panel = panel ?? new PanelHost(vscodeContext.extensionUri, events);
          panel.bind(events);
          if (kind === 'input') run.waiting = true;
          panel.send({ type: kind, screen });
        },
        onDone: () => {
          if (!live()) return;
          finish('done', 'Programme terminé');
          vscode.window.showInformationMessage('Exécution terminée avec succès');
        },
        onError: message => {
          if (!live()) return;
          output.appendLine(`Erreur : ${message}`);
          finish('error', `Erreur : ${message}`);
          vscode.window.showErrorMessage(`Erreur d'exécution: ${message}`);
        },
        onStopped: () => {
          if (!live()) return;
          output.appendLine('Exécution arrêtée');
          finish('done', 'Exécution arrêtée');
        },
      });
      current = run;
    } catch (error: any) {
      output.appendLine(`Erreur : ${error.message}`);
      vscode.window.showErrorMessage(`Erreur d'exécution: ${error.message}`);
    }
  }));

  // ==========================================
  // 2. COMMANDE : Valider la syntaxe
  // ==========================================
  vscodeContext.subscriptions.push(vscode.commands.registerCommand('rpgle.validate', () => {
    const editor = vscode.window.activeTextEditor;
    if (!editor) {
      vscode.window.showErrorMessage('Aucun fichier ouvert');
      return;
    }

    try {
      new Parser(new Lexer(editor.document.getText(), lexerOptions(editor.document)).tokenize()).parse();
      vscode.window.showInformationMessage('Syntaxe RPGLE valide ✓');
    } catch (error: any) {
      vscode.window.showErrorMessage(`Erreur de syntaxe: ${error.message}`);
    }
  }));

  // ==========================================
  // 3. DIAGNOSTIC EN TEMPS RÉEL (Soulignement rouge)
  // ==========================================
  const validateIfRpgle = (document: vscode.TextDocument) => {
    if (document.languageId === 'rpgle') {
      validateDocument(document, diagnostics);
    }
  };

  vscodeContext.subscriptions.push(
    vscode.workspace.onDidOpenTextDocument(validateIfRpgle),
    vscode.workspace.onDidChangeTextDocument(event => validateIfRpgle(event.document)),
    vscode.workspace.onDidCloseTextDocument(document => diagnostics.delete(document.uri))
  );

  vscode.workspace.textDocuments.forEach(validateIfRpgle);
}

// Dossier context/ : le plus proche en remontant depuis le fichier, sinon celui du dossier de travail
function contextFolderOf(document: vscode.TextDocument): string {
  const workspaceFolder = vscode.workspace.getWorkspaceFolder(document.uri);
  return findContextFolder(document.uri.fsPath, workspaceFolder?.uri.fsPath);
}

// Les membres /COPY sont cherchés à partir du dossier du document ; un document non enregistré n'en trouve aucun
function lexerOptions(document: vscode.TextDocument): LexerOptions {
  const rpgppopt = rpgppoptSetting();
  return document.uri.scheme === 'file' ? { path: document.uri.fsPath, rpgppopt } : { resolveCopy: () => undefined, rpgppopt };
}

// Réglage rpgle.rpgppopt : RPGPPOPT de CRTSQLRPGI (*NONE par défaut, comme sur IBM i)
function rpgppoptSetting(): string {
  return vscode.workspace.getConfiguration('rpgle').get<string>('rpgppopt', '*NONE');
}

function validateDocument(document: vscode.TextDocument, diagnosticCollection: vscode.DiagnosticCollection) {
  const found: vscode.Diagnostic[] = [];

  try {
    new Parser(new Lexer(document.getText(), lexerOptions(document)).tokenize()).parse();
  } catch (error: any) {
    const match = error.message.match(/ligne (\d+)/i) || error.message.match(/line (\d+)/i);
    const line = match ? parseInt(match[1]) - 1 : 0;
    const range = new vscode.Range(line, 0, line, Number.MAX_VALUE);
    found.push(new vscode.Diagnostic(range, error.message, vscode.DiagnosticSeverity.Error));
  }

  diagnosticCollection.set(document.uri, found);
}

export function deactivate() {}
