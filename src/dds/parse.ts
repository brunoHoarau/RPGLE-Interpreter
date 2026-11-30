// DDS : analyseur de source en colonnes (fichier écran) -> éléments, sans lien avec le moteur d'écrans
import { DdsCondition, DdsColumns, continuationArea, ddsError, splitColumns } from './columns';
import { scanArea } from './keywords';

export type { DdsCondition } from './columns';

export interface DdsKeyword {
  name: string;
  args?: string;
  line: number;
  conditions: DdsCondition[];
}

export interface DdsItem {
  line: number;
  kind: 'file' | 'record' | 'field' | 'constant';
  conditions: DdsCondition[];
  name?: string;
  referenced: boolean;
  length?: number;
  type?: string;
  decimals?: number;
  usage?: string;
  row?: number;
  col?: number;
  text?: string;
  keywords: DdsKeyword[];
}

interface Assembled {
  text: string;
  segments: { start: number; line: number }[];
  lastIndex: number; // index (0-based) de la dernière ligne consommée
}

// Rassemble la zone 45-80 et ses continuations : "-" conserve les blancs de tête de la suite, "+" les ignore
function assemble(lines: string[], index: number, first: DdsColumns, path: string): Assembled {
  let text = first.area.replace(/\s+$/, '');
  const segments = [{ start: 0, line: index + 1 }];
  let last = index;
  while (/[-+]$/.test(text)) {
    const mark = text[text.length - 1];
    text = text.slice(0, -1);
    const next = continuationArea(lines[last + 1], last + 2, path);
    if (next === null) throw ddsError(path, last + 1, `continuation sans suite après "${mark}"`);
    last++;
    segments.push({ start: text.length, line: last + 1 });
    text += (mark === '+' ? next.replace(/^\s+/, '') : next).replace(/\s+$/, '');
  }
  return { text, segments, lastIndex: last };
}

export function parseDds(source: string, path: string): DdsItem[] {
  const lines = source.replace(/^﻿/, '').split(/\r?\n/);
  const items: DdsItem[] = [];
  let current: DdsItem | undefined;
  let inFormat = false;

  for (let i = 0; i < lines.length; i++) {
    const cols = splitColumns(lines[i], i + 1, path);
    if (!cols) continue;
    const lineNo = i + 1;
    const asm = assemble(lines, i, cols, path);
    i = asm.lastIndex;
    const lineAt = (offset: number): number => {
      let line = asm.segments[0].line;
      for (const s of asm.segments) if (offset >= s.start) line = s.line;
      return line;
    };
    const isConstant = !cols.recordStart && !cols.name && cols.row !== undefined;
    const scanned = scanArea(asm.text, lineAt, path, isConstant);
    const keywords: DdsKeyword[] = scanned.keywords.map(k => ({
      name: k.name,
      ...(k.args === undefined ? {} : { args: k.args }),
      line: lineAt(k.offset),
      conditions: cols.conditions,
    }));

    if (!cols.recordStart && !cols.name && cols.row === undefined) {
      // ligne de mots-clés : s'applique à l'élément précédent, avec sa propre condition ; sinon niveau fichier
      if (keywords.length === 0) throw ddsError(path, lineNo, 'ligne sans contenu : rien à conditionner');
      if (!current) {
        current = { line: lineNo, kind: 'file', conditions: [], referenced: false, keywords: [] };
        items.push(current);
      }
      current.keywords.push(...keywords);
      continue;
    }

    let kind: DdsItem['kind'];
    if (cols.recordStart) {
      kind = 'record';
      inFormat = true;
    } else if (cols.name) {
      if (!inFormat) throw ddsError(path, lineNo, `zone ${cols.name} déclarée hors d'un format d'enregistrement`);
      kind = 'field';
    } else {
      // sans littéral : zone système positionnée (DATE, TIME, USER...), field sans nom
      if (scanned.literal === undefined && keywords.length === 0) throw ddsError(path, lineNo, 'littéral attendu entre apostrophes pour une constante (ligne/colonne sans nom)');
      if (!inFormat) throw ddsError(path, lineNo, 'constante déclarée hors d\'un format d\'enregistrement');
      kind = scanned.literal === undefined ? 'field' : 'constant';
    }
    current = {
      line: lineNo,
      kind,
      conditions: cols.conditions,
      name: cols.name,
      referenced: cols.referenced,
      length: cols.length,
      type: cols.type,
      decimals: cols.decimals,
      usage: cols.usage,
      row: cols.row,
      col: cols.col,
      text: scanned.literal,
      keywords,
    };
    items.push(current);
  }
  return items;
}
