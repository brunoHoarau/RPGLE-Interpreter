// DDS -> modèle d'écran : le source est converti en objet displays.json brut, puis passé à normalizeDisplays
// (un seul chemin d'exécution, mêmes validations que displays.json)
import { normalizeDisplays } from '../screens/definition';
import type { DisplayFileDefinition } from '../screens/definition';
import { place, refuse, words } from './convert-args';
import type { Ctx, ResolveField } from './convert-args';
import { constantOf, checkKeywords, fieldOf, refFileOf, systemOf } from './convert-fields';
import { addKey, applyRecordKeywords, noArgs } from './convert-record';
import type { DdsItem } from './parse';
import { parseDds } from './parse';

export type { ResolveField };

// Niveau fichier : DSPSIZ (24 x 80 seulement), INDARA, CAnn/CFnn, REF ; PRINT est accepté sans effet
function applyFileKeywords(item: DdsItem, raw: any, ctx: Ctx): void {
  checkKeywords('file', item.keywords, ctx);
  for (const k of item.keywords) {
    if (/^C[AF]\d\d$/.test(k.name)) addKey(raw.keys, k, ctx);
    else if (k.name === 'INDARA') { noArgs(k, ctx); raw.indara = true; }
    else if (k.name === 'REF') ctx.refFile = refFileOf(k);
    else if (k.name === 'DSPSIZ') {
      const w = words(k.args ?? '').map(x => x.text.toUpperCase());
      if (w[0] !== '24' || w[1] !== '80' || w.length > 3 || (w[2] !== undefined && w[2] !== '*DS3')) {
        throw refuse(ctx, `DSPSIZ(${k.args ?? ''}) : seul l'écran 24 x 80 (*DS3) est géré (${place(ctx, k.line)})`);
      }
    }
  }
}

// SFLRCDNBR : mot-clé de zone du contrôle de sous-fichier -> control.recordNumber (SFLRCDNBR(CURSOR) non géré)
function recordNumberOf(item: DdsItem, format: any, ctx: Ctx): void {
  const k = item.keywords.find(x => x.name === 'SFLRCDNBR');
  if (!k) return;
  const where = place(ctx, k.line);
  if (k.args !== undefined) throw refuse(ctx, `SFLRCDNBR(${k.args}) non géré : seul SFLRCDNBR sans paramètre l'est (${where})`);
  if (!format.control) throw refuse(ctx, `SFLRCDNBR hors d'un format SFLCTL (${where})`);
  if (format.control.recordNumber !== undefined) throw refuse(ctx, `SFLRCDNBR déclaré deux fois (${where})`);
  format.control.recordNumber = item.name!.toUpperCase();
}

function newFormat(item: DdsItem, raw: any, ctx: Ctx): any {
  const name = item.name!.toUpperCase();
  const where = `format ${name}, ligne ${item.line}`;
  if (item.referenced || item.length !== undefined || item.type !== undefined || item.decimals !== undefined ||
      item.usage !== undefined || item.row !== undefined || item.col !== undefined) {
    throw refuse(ctx, `${where} : un format (colonne 17 = R) ne porte ni longueur, ni type, ni décimales, ni usage, ni position`);
  }
  if (item.conditions.length > 0) throw refuse(ctx, `${where} : un format (colonne 17 = R) ne porte aucun indicateur de conditionnement`);
  if (name in raw.formats) throw refuse(ctx, `${where} : le format ${name} est déjà déclaré`);
  ctx.format = name;
  const format = { keys: {}, constants: [], fields: [], overlay: false };
  raw.formats[name] = format;
  checkKeywords('record', item.keywords, ctx, item.conditions);
  applyRecordKeywords(item.keywords, format, ctx);
  return format;
}

// Source DDS -> { fichier écran: objet displays.json brut } ; fileName = nom du fichier écran en majuscules
function convertDds(source: string, fileName: string, resolveField: ResolveField, path: string): { raw: { [file: string]: any }; lines: Map<string, number> } {
  const ctx: Ctx = { path, resolve: resolveField };
  const lines = new Map<string, number>();
  const file: any = { keys: {}, formats: {} };
  let format: any;
  for (const item of parseDds(source, path)) {
    if (item.kind === 'file') applyFileKeywords(item, file, ctx);
    else if (item.kind === 'record') { format = newFormat(item, file, ctx); lines.set(ctx.format!, item.line); }
    else if (item.kind === 'constant') format.constants.push(constantOf(item, ctx));
    else if (item.name) { format.fields.push(fieldOf(item, ctx)); recordNumberOf(item, format, ctx); lines.set(`${ctx.format}/${item.name.toUpperCase()}`, item.line); }
    else (format.fields as any[]).push(systemOf(item, ctx));
  }
  return { raw: { [fileName]: file }, lines };
}

export const ddsToRaw = (source: string, fileName: string, resolveField: ResolveField, path: string): { [file: string]: any } =>
  convertDds(source, fileName, resolveField, path).raw;

// Les validations de normalizeDisplays nomment le format (et la zone) : la ligne DDS correspondante est ajoutée au message
export function importDds(source: string, fileName: string, resolveField: ResolveField, path: string): { [file: string]: DisplayFileDefinition } {
  const { raw, lines } = convertDds(source, fileName, resolveField, path);
  try {
    return normalizeDisplays(raw, path);
  } catch (e: any) {
    const m = /format '([^']+)'(?:, zone '([^']+)')?/.exec(e.message);
    const line = m && (lines.get(`${m[1]}/${m[2]}`) ?? lines.get(m[1]));
    if (line !== undefined) e.message += ` (source DDS ${path}, ligne ${line})`;
    throw e;
  }
}
