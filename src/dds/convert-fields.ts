// DDS -> displays.json : zones, zones système, constantes et attributs d'affichage
import { baseName, conditionText, place, refuse, words } from './convert-args';
import type { Ctx } from './convert-args';
import { CONDITIONABLE, isKnown } from './known';
import type { Level } from './known';
import type { DdsCondition, DdsItem, DdsKeyword } from './parse';

// Refuse le premier mot-clé hors de la liste du niveau (ou une paire de parenthèses sans mot-clé)
export function checkKeywords(level: Level, keywords: DdsKeyword[], ctx: Ctx, owner: DdsCondition[] = []): void {
  for (const k of keywords) {
    if (k.name === '') throw refuse(ctx, `paramètres entre parenthèses sans mot-clé, par exemple une seconde taille DSPSIZ non gérée (${place(ctx, k.line)})`);
    if (!isKnown(level, k.name)) throw refuse(ctx, `mot-clé ${k.name} non géré (${place(ctx, k.line)})`);
    if (!CONDITIONABLE.includes(k.name) && k.conditions.length > 0 && conditionText(k.conditions) !== conditionText(owner)) {
      throw refuse(ctx, `${k.name} conditionné par indicateur (${conditionText(k.conditions)}) : non géré, le modèle ne le conditionne pas (${place(ctx, k.line)})`);
    }
  }
}

const one = (keywords: DdsKeyword[], name: string, ctx: Ctx): DdsKeyword | undefined => {
  const found = keywords.filter(k => k.name === name);
  if (found.length > 1) throw refuse(ctx, `${name} déclaré deux fois (${place(ctx, found[1].line)})`);
  return found[0];
};

const COSMETIC = ['HI', 'RI', 'UL', 'BL', 'CS', 'PC', 'ND'];

// DSPATR et COLOR d'une même ligne source : un attribut, conditionné par la condition de CETTE ligne (jamais celle de la zone)
export function attributesOf(keywords: DdsKeyword[], ctx: Ctx): any[] | undefined {
  const byLine = new Map<number, any>();
  for (const k of keywords) {
    if (k.name !== 'DSPATR' && k.name !== 'COLOR') continue;
    const entry = byLine.get(k.line) ?? { attributes: [] as string[], ...(conditionText(k.conditions) ? { if: conditionText(k.conditions) } : {}) };
    byLine.set(k.line, entry);
    const w = words(k.args ?? '');
    if (w.length === 0 || w.some(x => x.quoted || x.text.startsWith('&'))) {
      throw refuse(ctx, `${k.name}(${k.args ?? ''}) : valeurs fixes attendues, pas de zone ni de littéral (${place(ctx, k.line)})`);
    }
    if (k.name === 'DSPATR') {
      for (const x of w) {
        const v = x.text.toUpperCase();
        if (v === 'PR' || v === 'MDT') throw refuse(ctx, `DSPATR(${v}) : non géré, change le comportement de la zone (${place(ctx, k.line)})`);
        if (!COSMETIC.includes(v)) throw refuse(ctx, `DSPATR(${v}) : valeur inconnue, seuls ${COSMETIC.join(' ')} sont gérés (${place(ctx, k.line)})`);
        entry.attributes.push(v);
      }
    }
    else if (w.length !== 1 || entry.color !== undefined) throw refuse(ctx, `COLOR(${k.args}) : une seule couleur par ligne attendue (${place(ctx, k.line)})`);
    else entry.color = w[0].text.toUpperCase();
  }
  return byLine.size === 0 ? undefined : [...byLine.values()];
}

export function constantOf(item: DdsItem, ctx: Ctx): any {
  checkKeywords('constant', item.keywords, ctx, item.conditions);
  checkPosition(item, ctx);
  if (item.text === '') throw refuse(ctx, `constante vide (${place(ctx, item.line)})`);
  const raw: any = { row: item.row, col: item.col, text: item.text };
  if (conditionText(item.conditions)) raw.if = conditionText(item.conditions);
  const attributes = attributesOf(item.keywords, ctx);
  if (attributes) raw.attributes = attributes;
  return raw;
}

function checkPosition(item: DdsItem, ctx: Ctx): void {
  if (item.row !== undefined && item.row < 1) throw refuse(ctx, `ligne ${item.row} invalide : 1 ou plus attendu (${place(ctx, item.line)})`);
  if (item.col !== undefined && item.col < 1) throw refuse(ctx, `colonne ${item.col} invalide : 1 ou plus attendu (${place(ctx, item.line)})`);
}

// DATE / TIME : zone système sans nom, sortie seule ; EDTCDE(Y) = date JJ/MM/AA
export function systemOf(item: DdsItem, ctx: Ctx): any {
  checkKeywords('system', item.keywords, ctx, item.conditions);
  const which = item.keywords.filter(k => k.name === 'DATE' || k.name === 'TIME');
  if (which.length !== 1) throw refuse(ctx, `zone sans nom : un seul mot-clé DATE ou TIME attendu (${place(ctx, item.line)})`);
  if (which[0].args !== undefined) throw refuse(ctx, `${which[0].name} ne prend pas de paramètre (${place(ctx, which[0].line)})`);
  if (item.usage !== undefined && item.usage !== 'O') throw refuse(ctx, `zone ${which[0].name} : usage O attendu (${place(ctx, item.line)})`);
  if (item.row === undefined || item.col === undefined) throw refuse(ctx, `zone ${which[0].name} : ligne et colonne obligatoires (${place(ctx, item.line)})`);
  checkPosition(item, ctx);
  const raw: any = { system: which[0].name, usage: 'O', row: item.row, col: item.col };
  const attributes = attributesOf(item.keywords, ctx);
  if (attributes) raw.attributes = attributes;
  const edt = one(item.keywords, 'EDTCDE', ctx);
  if (edt) {
    if ((edt.args ?? '').trim().toUpperCase() !== 'Y') throw refuse(ctx, `EDTCDE(${edt.args ?? ''}) : seul EDTCDE(Y) est géré (${place(ctx, edt.line)})`);
    raw.editCode = 'Y';
  }
  if (conditionText(item.conditions)) raw.if = conditionText(item.conditions);
  return raw;
}

// Type de displays.json d'une zone : lu dans les colonnes 30-37, ou résolu par REFFLD / REF pour une zone par référence
function typeOf(item: DdsItem, name: string, ctx: Ctx): string {
  const where = place(ctx, item.line);
  if (item.referenced) {
    if (item.length !== undefined || item.type !== undefined || item.decimals !== undefined) {
      throw refuse(ctx, `zone ${name} : longueur et type ne se combinent pas avec R (zone par référence) : retirez-les (${where})`);
    }
    const reffld = words(one(item.keywords, 'REFFLD', ctx)?.args ?? '');
    const field = baseName(reffld[0]?.text ?? name);
    const fileWord = reffld[1]?.text;
    if (fileWord !== undefined && !fileWord.includes('/') && fileWord.startsWith('*')) throw refuse(ctx, `zone ${name} : REFFLD(... ${fileWord}) non géré, un nom de fichier est attendu (${where})`);
    const file = fileWord === undefined ? ctx.refFile : baseName(fileWord);
    let type: string | undefined;
    try { type = ctx.resolve(file, field); } catch (e: any) { throw refuse(ctx, `zone ${name} du format ${ctx.format} (ligne ${item.line}) : ${e.message}`); }
    if (type === undefined) {
      throw refuse(ctx, `zone ${name} du format ${ctx.format} (ligne ${item.line}) : type introuvable pour la zone ${field} du fichier ${file ?? '(aucun : REF ou REFFLD absent)'} ; déclarez-la dans les tables du contexte`);
    }
    return type;
  }
  if (item.length === undefined || item.length < 1) throw refuse(ctx, `zone ${name} : longueur 1 ou plus obligatoire, trouvé ${item.length ?? 'aucune'} (${where})`);
  const type = item.type ?? (item.decimals === undefined ? 'A' : 'S');
  if (type === 'A') {
    if (item.decimals !== undefined) throw refuse(ctx, `zone ${name} : décimales interdites sur une zone alphanumérique A (${where})`);
    return `char(${item.length})`;
  }
  if (type === 'S' || type === 'P') return `zoned(${item.length}:${item.decimals ?? 0})`;
  throw refuse(ctx, `zone ${name} : type de données ${type} non géré (A, S et P sont gérés) (${where})`);
}

function valuesOf(k: DdsKeyword, ctx: Ctx): string[] {
  const w = words(k.args ?? '');
  if (w.length === 0) throw refuse(ctx, `VALUES sans valeur (${place(ctx, k.line)})`);
  return w.map(x => x.text);
}

export function fieldOf(item: DdsItem, ctx: Ctx): any {
  const name = item.name!.toUpperCase();
  checkKeywords('field', item.keywords, ctx, item.conditions);
  if (!item.referenced && item.keywords.some(k => k.name === 'REFFLD')) {
    throw refuse(ctx, `zone ${name} : REFFLD exige R en colonne 29 (${place(ctx, item.line)})`);
  }
  checkPosition(item, ctx);
  const usage = item.usage ?? 'O';
  if (usage === 'M') throw refuse(ctx, `zone ${name} : usage M non géré (${place(ctx, item.line)})`);
  const raw: any = { name, type: typeOf(item, name, ctx), usage };
  if (usage === 'H' && (item.row !== undefined || item.col !== undefined)) {
    throw refuse(ctx, `zone ${name} : usage H sans position : retirez la ligne et la colonne (${place(ctx, item.line)})`);
  }
  if (usage !== 'H') {
    if (item.row === undefined || item.col === undefined) throw refuse(ctx, `zone ${name} : ligne et colonne obligatoires (sauf usage H) (${place(ctx, item.line)})`);
    raw.row = item.row;
    raw.col = item.col;
  }
  if (conditionText(item.conditions)) raw.if = conditionText(item.conditions);
  const check = one(item.keywords, 'CHECK', ctx);
  if (check) {
    if ((check.args ?? '').trim().toUpperCase() !== 'LC') throw refuse(ctx, `CHECK(${check.args ?? ''}) : seul CHECK(LC) est géré (${place(ctx, check.line)})`);
    raw.lc = true;
  }
  const values = one(item.keywords, 'VALUES', ctx);
  if (values) raw.values = valuesOf(values, ctx);
  const attributes = attributesOf(item.keywords, ctx);
  if (attributes) raw.attributes = attributes;
  return raw;
}

// Fichier de référence de REF(*LIBL/F) : premier mot, sans bibliothèque
export const refFileOf = (k: DdsKeyword): string | undefined => {
  const w = words(k.args ?? '')[0];
  return w ? baseName(w.text) : undefined;
};
