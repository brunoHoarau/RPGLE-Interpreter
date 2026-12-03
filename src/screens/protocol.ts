// Protocole SPECIAL entre l'interpréteur et le simulateur d'écran, et interface du terminal

export interface SpecialCall {
  option: 'O' | 'C' | 'W' | 'R' | 'SW' | 'SC' | 'SU' | 'SR';   // entrée ; S* : WRITE, CHAIN, UPDATE, READC d'un format sous-fichier
  status: '0' | '1' | '2';         // sortie : 0 normal, 2 erreur, 1 = CHAIN absent ou fin de READC (sous-fichier)
  rrn?: number;                    // entrée/sortie : rang de la ligne (SW, SC, SU, SR)
  error: number;                   // sortie : code d'erreur si status = 2
  message?: string;                // sortie : message d'erreur lisible si status = 2
  key?: string;                    // sortie de R : touche pressée (ENTER, F1…F24, PAGEUP, PAGEDOWN), pour l'octet AID de l'INFDS
  cursor?: { row: number; col: number };   // sortie de R : position du curseur (INFDS POS(370)), si le terminal la fournit
  subfileCount?: number;           // sortie de R : nombre d'enregistrements du sous-fichier du format lu (INFDS POS(380))
  area: string;                    // entrée/sortie : image de l'enregistrement du format
  format: string;                  // paramètre supplémentaire : nom du format (W, R)
  indicators: string;              // paramètre supplémentaire : 99 caractères '0'/'1' (indicateur nn = position nn)
}

// Synchrone ; modifie ses paramètres
export interface SpecialRoutine { call(parameters: SpecialCall): void; }

// Style d'une zone ou d'une constante, résolu selon les indicateurs : couleur (GRN BLU RED TRQ WHT YLW PNK) et attributs (HI RI UL BL CS PC ND)
export interface CellStyle { color?: string; attrs?: string[] }

export interface Screen {
  file: string;
  format: string;
  fields: { name: string; row: number; col: number; length: number;
            usage: 'I' | 'O' | 'B'; numeric: boolean; value: string; style?: CellStyle }[];   // zones affichées (ni H, ni "if" faux)
  constants: { row: number; col: number; text: string; style?: CellStyle }[];             // constantes dont le "if" est vrai
  errors?: string[];                                                   // ERRMSG : messages d'erreur du format dont la condition est vraie (ligne 24)
  message?: string;                                                    // erreur de saisie, ligne 24
  formats?: string[];                                                  // formats affichés (composition), du plus ancien au dernier écrit
  subfile?: ScreenSubfile;                                             // page affichée du sous-fichier
  window?: { row: number; col: number; height: number; width: number; title?: string; border?: CellStyle };   // format fenêtre : cadre ; ses zones et constantes sont déjà en positions d'écran
  underlying?: Screen;                                                 // écran dessous (lui-même éventuellement une fenêtre)
}

// Page affichée d'un sous-fichier : positions d'écran déjà décalées par ligne
export interface ScreenSubfile {
  format: string;
  rows: { rrn: number; fields: Screen['fields'] }[];
  end?: string;                    // texte de SFLEND (A suivre... / Fin / +)
  folded: boolean;                 // forme tronquée (SFLDROP)
  loaded: { rrn: number; values: { [name: string]: string } }[];   // toutes les lignes chargées (valeurs affichées, zones H comprises) : le scénario y cherche ses lignes
}

// key : ENTER, F1…F24, PAGEUP, PAGEDOWN
export interface ScreenInput {
  key: string;
  fields: { [name: string]: string };
  cursor?: { row: number; col: number };   // position du curseur à la saisie (1-based)
  lines?: { rrn: number; fields: { [name: string]: string } }[];   // saisie sur les lignes du sous-fichier
}

export interface Terminal {
  show(screen: Screen): void;         // affiche (W, et réaffichage avec message)
  input(screen: Screen): ScreenInput; // attend la saisie ; synchrone
}

// 01299 : statut RPG « autre erreur d'E/S », code rendu par le simulateur pour tous ses statuts 2
export const ERROR_CODE = 1299;
// 01021 : WRITE d'un rang déjà actif du sous-fichier
export const DUPLICATE_RRN = 1021;

export function failCall(p: SpecialCall, message: string, error = ERROR_CODE): void {
  p.status = '2';
  p.error = error;
  p.message = message;
}
