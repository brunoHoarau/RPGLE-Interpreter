import { InterpreterState } from './state';

const DEFAULT_PROGRAM = 'QRPGLE';

// Texte de contexte : option jobContext, puis variable d'environnement, puis défaut ; majuscules
function text(s: InterpreterState, given: string | number | undefined, envName: string | undefined, fallback: string): string {
  const value = given !== undefined ? String(given) : envName ? process.env[envName] : undefined;
  return (value !== undefined && value !== '' ? value : fallback).toUpperCase();
}

function jobNumber(s: InterpreterState): number {
  const given = s.options.jobContext?.jobNumber;
  const raw = given !== undefined ? String(given) : process.env.IBMI_JOB_NUMBER;
  if (raw === undefined || raw === '') return 100001;
  if (!/^[0-9]{1,6}$/.test(raw.trim())) throw new Error(`Numéro de job invalide « ${raw} » (jobContext.jobNumber ou IBMI_JOB_NUMBER) : 1 à 6 chiffres attendus`);
  return parseInt(raw, 10);
}

// Nom du programme : fichier source sans extension, en majuscules, 10 caractères
function programName(s: InterpreterState): string {
  const raw = s.programName ?? s.options.jobContext?.programName ?? DEFAULT_PROGRAM;
  return raw.replace(/\.[^.\/]*$/, '').toUpperCase().slice(0, 10);
}

// Valeur courante de chaque sous-zone spéciale de la PSDS
function psdsValues(s: InterpreterState): Record<string, string | number> {
  const job = s.options.jobContext ?? {};
  const now = s.runtime.now();
  const pgm = programName(s);
  const lib = text(s, job.programLibrary, 'IBMI_PGM_LIB', 'QGPL');
  const user = text(s, job.jobUser, 'IBMI_JOB_USER', 'QUSER');
  return {
    proc: pgm,
    status: s.runtime.status,
    routine: (s.routines[s.routines.length - 1] ?? '*DETC').toUpperCase(),
    parms: s.parmCounts[0] ?? 0,
    prevStatus: s.runtime.previousStatus,
    programLibrary: lib,
    jobName: text(s, job.jobName, 'IBMI_JOB_NAME', 'QDFTJOBD'),
    jobUser: user,
    jobNumber: jobNumber(s),
    date: now.getDate() * 10000 + (now.getMonth() + 1) * 100 + now.getFullYear() % 100,
    time: now.getHours() * 10000 + now.getMinutes() * 100 + now.getSeconds(),
    sourceFile: text(s, job.sourceFile, undefined, 'QRPGLESRC'),
    sourceLibrary: text(s, job.sourceLibrary, undefined, lib),
    sourceMember: text(s, job.sourceMember, undefined, pgm),
    programName: pgm,
    module: pgm,
    currentUser: text(s, job.currentUser, undefined, user),
  };
}

// Déclaration de la PSDS : pose toutes les valeurs, puis suit les changements de statut
export function declarePsds(s: InterpreterState, node: any): void {
  s.psds = { name: node.name, fields: node.fields.filter((f: any) => f.psds).map((f: any) => ({ name: f.name, special: f.psds })) };
  s.runtime.onStatusChange = () => refreshPsds(s, ['status', 'prevStatus']);
  refreshPsds(s);
}

// Rafraîchit les sous-zones (seulement celles de `only` si précisé) ; les valeurs fixes sont des chaînes tronquées par le type
export function refreshPsds(s: InterpreterState, only?: string[]): void {
  if (!s.psds) return;
  const values = psdsValues(s);
  for (const field of s.psds.fields) {
    if (only && !only.includes(field.special)) continue;
    const value = values[field.special];
    s.runtime.setField(s.psds.name, field.name, typeof value === 'string' ? value.slice(0, 10) : value);
  }
}
