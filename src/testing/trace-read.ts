import * as fs from 'fs';
import type { Screen } from '../screens/protocol';

export interface TraceEntry { program: string; screens: Screen[]; }

// Lit la trace écrite par rpgle-test (une ligne JSON par call). Fichier absent : [] ; lignes vides ignorées.
export function readTrace(file: string): TraceEntry[] {
  if (!fs.existsSync(file)) return [];
  const entries: TraceEntry[] = [];
  fs.readFileSync(file, 'utf8').split(/\r?\n/).forEach((text, i) => {
    if (text.trim() === '') return;
    let value: any;
    try {
      value = JSON.parse(text);
    } catch (e) {
      throw new Error(`Trace illisible : ligne ${i + 1} n'est pas du JSON valide`);
    }
    if (!value || typeof value.program !== 'string' || !Array.isArray(value.screens)) {
      throw new Error(`Trace illisible : ligne ${i + 1} doit contenir program et screens`);
    }
    entries.push({ program: value.program, screens: value.screens });
  });
  return entries;
}
