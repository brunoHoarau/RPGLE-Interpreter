// DDS -> displays.json : mots-clés d'un format (touches, fenêtre, sous-fichier et contrôle)
import { conditionText, groupsOf, place, refuse, words } from './convert-args';
import type { Ctx, Word } from './convert-args';
import type { DdsKeyword } from './parse';

// Mots-clés du contrôle de sous-fichier -> clé de displays.json (control)
const CONTROL_KEY: { [name: string]: string } = {
  SFLCTL: 'subfile', SFLSIZ: 'size', SFLPAG: 'page', SFLDSP: 'display', SFLDSPCTL: 'displayControl',
  SFLCLR: 'clear', SFLEND: 'end', SFLCSRRRN: 'cursorRrn',
};
const CONDITIONAL = ['SFLDSP', 'SFLDSPCTL', 'SFLCLR'];

// CAnn / CFnn : "nn" ou "nn 'texte'" (texte ignoré) ; sans paramètre = touche autorisée sans indicateur
export function addKey(keys: { [key: string]: string | null }, k: DdsKeyword, ctx: Ctx): void {
  if (k.name in keys) throw refuse(ctx, `touche ${k.name} déclarée deux fois (${place(ctx, k.line)})`);
  if (k.args === undefined) { keys[k.name] = null; return; }
  const w = words(k.args);
  if (w.length < 1 || w.length > 2 || w[0].quoted || !/^\d\d$/.test(w[0].text) || (w[1] && !w[1].quoted)) {
    throw refuse(ctx, `${k.name}(${k.args}) : indicateur à deux chiffres puis texte facultatif attendus (${place(ctx, k.line)})`);
  }
  keys[k.name] = w[0].text;
}

export function noArgs(k: DdsKeyword, ctx: Ctx): void {
  if (k.args !== undefined) throw refuse(ctx, `${k.name} ne prend pas de paramètre (${place(ctx, k.line)})`);
}

function integer(k: DdsKeyword, ctx: Ctx): number {
  const text = (k.args ?? '').trim();
  if (!/^\d+$/.test(text)) throw refuse(ctx, `${k.name}(${k.args ?? ''}) : entier attendu (${place(ctx, k.line)})`);
  return Number(text);
}

function windowOf(k: DdsKeyword, ctx: Ctx): any {
  const w = words(k.args ?? '');
  const bad = w.length < 4 || w.length > 5 || w.slice(0, 4).some(x => !/^\d+$/.test(x.text)) || (w[4] && w[4].text.toUpperCase() !== '*NOMSGLIN');
  if (bad) throw refuse(ctx, `WINDOW(${k.args ?? ''}) : quatre entiers (ligne colonne hauteur largeur) puis *NOMSGLIN facultatif attendus (${place(ctx, k.line)})`);
  return { row: Number(w[0].text), col: Number(w[1].text), height: Number(w[2].text), width: Number(w[3].text), noMsgLine: w.length === 5 };
}

// Groupes "(*COLOR BLU) (*DSPATR RI)" : [mot-clé du groupe, paramètres]
function groupsAs(k: DdsKeyword, ctx: Ctx): [string, Word[]][] {
  const { groups, bare } = groupsOf(k.args ?? '');
  if (bare.length > 0) throw refuse(ctx, `${k.name} : "${bare[0].text}" non géré, seuls les groupes entre parenthèses sont lus (${place(ctx, k.line)})`);
  return groups.map(g => [(g[0]?.text ?? '').toUpperCase(), g.slice(1)] as [string, Word[]]);
}

function borderOf(k: DdsKeyword, ctx: Ctx): any {
  const border: any = { attributes: [] };
  for (const [name, args] of groupsAs(k, ctx)) {
    if (name === '*COLOR' && args.length === 1) border.color = args[0].text.toUpperCase();
    else if (name === '*DSPATR' && args.length > 0) border.attributes.push(...args.map(a => a.text.toUpperCase()));
    else throw refuse(ctx, `WDWBORDER : groupe "${name}" non géré (${place(ctx, k.line)})`);
  }
  return border;
}

// Couleur et attribut du titre : cosmétiques, ignorés ; seul *TEXT 'texte' est conservé
function titleOf(k: DdsKeyword, ctx: Ctx): string {
  let title: string | undefined;
  for (const [name, args] of groupsAs(k, ctx)) {
    if (name === '*TEXT' && args.length === 1 && args[0].quoted) title = args[0].text;
    else if (!((name === '*COLOR' || name === '*DSPATR') && args.length > 0)) {
      throw refuse(ctx, `WDWTITLE : groupe "${name}" non géré, *TEXT 'texte' attendu (${place(ctx, k.line)})`);
    }
  }
  if (title === undefined) throw refuse(ctx, `WDWTITLE : groupe (*TEXT 'texte') manquant (${place(ctx, k.line)})`);
  return title;
}

function endOf(k: DdsKeyword, ctx: Ctx): any {
  const text = k.args === undefined ? '*MORE' : k.args.trim().toUpperCase();
  const when = conditionText(k.conditions);
  if (text === '*SCRBAR') return when ? { if: when, text: 'scrbar' } : 'scrbar';
  if (text !== '*MORE' && text !== '*PLUS') throw refuse(ctx, `SFLEND(${k.args}) : *MORE, *PLUS ou *SCRBAR attendu (${place(ctx, k.line)})`);
  return when ? { if: when, text } : { text };
}

// ERRMSG('texte') ; l'indicateur de réponse optionnel n'est pas géré (refusé)
function errmsgOf(k: DdsKeyword, ctx: Ctx): any {
  const w = words(k.args ?? '');
  if (w.length === 0 || !w[0].quoted) throw refuse(ctx, `ERRMSG(${k.args ?? ''}) : 'texte' attendu (${place(ctx, k.line)})`);
  if (w.length > 1) throw refuse(ctx, `ERRMSG : indicateur de réponse non géré (${place(ctx, k.line)})`);
  const when = conditionText(k.conditions);
  return when ? { text: w[0].text, if: when } : { text: w[0].text };
}

function controlValue(k: DdsKeyword, ctx: Ctx): any {
  if (CONDITIONAL.includes(k.name)) { noArgs(k, ctx); return conditionText(k.conditions) ?? null; }
  switch (k.name) {
    case 'SFLEND': return endOf(k, ctx);
    case 'SFLSIZ': case 'SFLPAG': return integer(k, ctx);
    case 'SFLCTL': return (k.args ?? '').trim().toUpperCase();
    default: {
      const m = /^&([A-Za-z][A-Za-z0-9_@#$]*)$/.exec((k.args ?? '').trim());
      if (!m) throw refuse(ctx, `SFLCSRRRN(${k.args ?? ''}) : &zone attendu (${place(ctx, k.line)})`);
      return m[1].toUpperCase();
    }
  }
}

// Applique les mots-clés d'un format à son objet brut (DSPATR/COLOR sont refusés avant, hors liste du niveau)
export function applyRecordKeywords(keywords: DdsKeyword[], raw: any, ctx: Ctx): void {
  const control: any = {};
  let first: DdsKeyword | undefined;
  const seen = new Set<string>();
  for (const k of keywords) {
    if (/^C[AF]\d\d$/.test(k.name)) { addKey(raw.keys, k, ctx); continue; }
    if (k.name in CONTROL_KEY) {
      first ??= k;
      const key = CONTROL_KEY[k.name];
      if (key in control) throw refuse(ctx, `${k.name} déclaré deux fois (${place(ctx, k.line)})`);
      control[key] = controlValue(k, ctx);
      continue;
    }
    switch (k.name) {
      case 'OVERLAY': noArgs(k, ctx); raw.overlay = true; break;
      case 'ASSUME': noArgs(k, ctx); raw.assume = true; break;
      case 'USRRSTDSP': noArgs(k, ctx); raw.userRestore = true; break;
      case 'ERRMSG': (raw.errorMessages ??= []).push(errmsgOf(k, ctx)); break;
      case 'SFL': noArgs(k, ctx); raw.subfile = {}; break;
      case 'WINDOW': case 'WDWBORDER': case 'WDWTITLE':
        if (seen.has(k.name)) throw refuse(ctx, `${k.name} déclaré deux fois (${place(ctx, k.line)})`);
        seen.add(k.name);
        if (k.name === 'WINDOW') raw.window = { ...raw.window, ...windowOf(k, ctx) };
        else if (k.name === 'WDWBORDER') raw.window = { ...raw.window, border: borderOf(k, ctx) };
        else raw.window = { ...raw.window, title: titleOf(k, ctx) };
        break;
    }
  }
  const wdw = keywords.find(k => k.name.startsWith('WDW'));
  if (raw.window && raw.window.row === undefined) throw refuse(ctx, `${wdw!.name} sans WINDOW (${place(ctx, wdw!.line)})`);
  if (!first) return;
  if (control.subfile === undefined) throw refuse(ctx, `${first.name} sans SFLCTL (${place(ctx, first.line)})`);
  if (control.size === undefined || control.page === undefined) {
    throw refuse(ctx, `SFLCTL ${control.subfile} : SFLSIZ et SFLPAG sont obligatoires (${place(ctx, first.line)})`);
  }
  raw.control = control;
}
