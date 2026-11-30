// DDS : découpage d'une ligne source en champs de colonnes (disposition standard d'un fichier écran)

export interface DdsCondition {
  indicator: number;
  negated: boolean;
}

export interface DdsColumns {
  conditions: DdsCondition[];
  recordStart: boolean; // colonne 17 = R
  name?: string; // colonnes 19-28
  referenced: boolean; // colonne 29 = R
  length?: number; // colonnes 30-34
  type?: string; // colonne 35
  decimals?: number; // colonnes 36-37
  usage?: string; // colonne 38
  row?: number; // colonnes 39-41
  col?: number; // colonnes 42-44
  area: string; // colonnes 45-80 : mots-clés et littéraux (blancs de tête conservés)
}

export function ddsError(path: string, line: number, message: string): Error {
  return new Error(`${path} ligne ${line} : ${message}`);
}

const USAGES = 'IOBHM';
const AREA_START = 44;
const AREA_MIN = 80;

function checkLine(raw: string, line: number, path: string): void {
  const tab = raw.indexOf('\t');
  if (tab >= 0 && tab < AREA_START) {
    throw ddsError(path, line, 'tabulation interdite dans les colonnes 1-44 : utilisez des espaces (disposition DDS en colonnes)');
  }
  if (raw.length < 6) throw ddsError(path, line, 'ligne trop courte : la colonne 6 doit contenir A');
  if (raw[5] !== 'A') throw ddsError(path, line, `colonne 6 : "A" attendu, trouvé "${raw[5]}"`);
}

function parseConditions(p: string, line: number, path: string): DdsCondition[] {
  if (p[6] !== ' ') throw ddsError(path, line, `colonne 7 : "${p[6]}" non supporté (lignes ET/OU de conditionnement)`);
  const conditions: DdsCondition[] = [];
  for (let start = 7; start < 16; start += 3) {
    const group = p.slice(start, start + 3);
    if (group.trim() === '') continue;
    const negated = group[0] === 'N';
    const digits = group.slice(1);
    if ((group[0] !== ' ' && !negated) || !/^\d\d$/.test(digits) || digits === '00') {
      throw ddsError(path, line, `indicateur "${group.trim()}" invalide en colonnes ${start + 1}-${start + 3} : [N]nn avec nn dans 01-99`);
    }
    conditions.push({ indicator: Number(digits), negated });
  }
  return conditions;
}

function number(text: string, what: string, line: number, path: string): number | undefined {
  if (text === '') return undefined;
  if (/^[+-]/.test(text)) throw ddsError(path, line, `${what} "${text}" : positionnement relatif non supporté`);
  if (!/^\d+$/.test(text)) throw ddsError(path, line, `${what} "${text}" invalide : entier attendu`);
  return Number(text);
}

// null = ligne vide ou commentaire (ignorée)
export function splitColumns(raw: string, line: number, path: string): DdsColumns | null {
  if (raw.trim() === '') return null;
  checkLine(raw, line, path);
  if (raw[6] === '*') return null;
  const p = raw.padEnd(AREA_MIN);
  const conditions = parseConditions(p, line, path);

  const recordStart = p[16] === 'R';
  if (p[16] !== ' ' && !recordStart) throw ddsError(path, line, `colonne 17 : "${p[16]}" non supporté (seul R, début de format, est géré)`);
  if (p[17] !== ' ') throw ddsError(path, line, `colonne 18 : "${p[17]}" non supporté (doit être blanche)`);
  if (p[28] !== ' ' && p[28] !== 'R') throw ddsError(path, line, `colonne 29 : "${p[28]}" non supporté (R = zone par référence)`);
  const name = p.slice(18, 28).trim();
  if (recordStart && name === '') throw ddsError(path, line, 'ligne trop courte : nom du format attendu en colonnes 19-28');

  const typeCol = p[34];
  if (typeCol !== ' ' && !/^[A-Za-z]$/.test(typeCol)) throw ddsError(path, line, `type de données "${typeCol}" invalide en colonne 35`);
  const usage = p[37];
  if (usage !== ' ' && !USAGES.includes(usage)) throw ddsError(path, line, `usage "${usage}" inconnu en colonne 38 (I, O, B, H ou M attendus)`);

  const length = number(p.slice(29, 34).trim(), 'longueur', line, path);
  const decimals = number(p.slice(35, 37).trim(), 'décimales', line, path);
  const row = number(p.slice(38, 41).trim(), 'ligne', line, path);
  const col = number(p.slice(41, 44).trim(), 'colonne', line, path);
  if ((row === undefined) !== (col === undefined)) {
    throw ddsError(path, line, 'ligne trop courte : ligne et colonne (39-44) doivent être renseignées ensemble');
  }

  return {
    conditions,
    recordStart,
    name: name || undefined,
    referenced: p[28] === 'R',
    length,
    type: typeCol === ' ' ? undefined : typeCol,
    decimals,
    usage: usage === ' ' ? undefined : usage,
    row,
    col,
    area: p.slice(AREA_START),
  };
}

// Zone 45-80 d'une ligne de continuation ; null si la ligne ne peut pas continuer (vide, commentaire, absente)
export function continuationArea(raw: string | undefined, line: number, path: string): string | null {
  if (raw === undefined || raw.trim() === '') return null;
  checkLine(raw, line, path);
  if (raw[6] === '*') return null;
  if (raw.slice(6, AREA_START).trim() !== '') {
    throw ddsError(path, line, 'ligne de continuation : les colonnes 7-44 doivent être blanches');
  }
  const area = raw.slice(AREA_START);
  return area.trim() === '' ? null : area;
}
