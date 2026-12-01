import { ExpressionNode } from '../../types';
import { NotSupportedError } from '../../errors';
import { fileState } from './operations';
import { DisplayState, InterpreterState } from '../state';

export const FILE_BUILTINS = new Set(['%eof', '%found', '%equal', '%open', '%status']);

// %EOF, %FOUND, %EQUAL, %OPEN : état d'un fichier, ou dernier état connu sans argument
export function fileBuiltin(s: InterpreterState, name: string, args: ExpressionNode[]): any {
  const builtin = name.toLowerCase();
  // %STATUS : dernier statut d'erreur interceptée ; %STATUS(fichier) : statut de la dernière opération sur ce fichier
  if (builtin === '%status') {
    if (args.length === 0) return s.runtime.status;
    const file = String(args[0].value).toUpperCase();
    return s.displays.get(file)?.status ?? fileState(s, file).status;
  }
  if (args.length > 0) {
    const screen = s.displays.get(String(args[0].value).toUpperCase());
    if (screen) return displayBuiltin(builtin, screen);
    const state = fileState(s, String(args[0].value));
    switch (builtin) {
      case '%open': return state.open;
      case '%eof':
        if (state.eof === undefined) {
          throw new NotSupportedError(`%EOF(${state.file.name}) après un CHAIN non trouvé`);
        }
        return state.eof;
      case '%found': return state.found;
      case '%equal': return state.equal;
    }
  } else {
    if (s.files.size === 0 && s.displays.size === 0) throw new Error(`${name.toUpperCase()} sans fichier déclaré`);
    switch (builtin) {
      case '%eof': return s.lastIndicators.eof;
      case '%found': return s.lastIndicators.found;
      case '%equal': return s.lastIndicators.equal;
    }
  }
  throw new Error(`Fonction ${name.toUpperCase()} inattendue pour un fichier`);
}

// %EOF, %FOUND, %OPEN d'un fichier écran : état du dernier READC / CHAIN de sous-fichier
function displayBuiltin(builtin: string, state: DisplayState): boolean {
  switch (builtin) {
    case '%open': return state.opened === true;
    case '%eof': return state.eof === true;
    case '%found': return state.found === true;
  }
  throw new NotSupportedError(`${builtin.toUpperCase()}(${state.file}) sur un fichier écran`);
}
