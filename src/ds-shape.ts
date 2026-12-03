import { DataTypeNode, DsLike } from './types';

// Origine d'une DS tirée d'un fichier (LIKEREC, EXTNAME) : table (nom du DCL-F pour LIKEREC, nom de la table
// pour EXTNAME), format (nom du programme, après RENAME, pour LIKEREC) et type d'extraction
export interface DsOrigin {
  table: string;
  format: string;
  usage: DsLike['usage'];
  via: 'likerec' | 'extname';
}

// Ce que le runtime retient d'une structure de données déclarée
export interface DsShape {
  fields: { name: string; type: DataTypeNode; start: number }[]; // Disposition : sous-zones dans l'ordre déclaré ; start = position de début 1-based
  initial: { [field: string]: any };              // Valeurs de déclaration (INZ ou défauts), clés en minuscules
  origin?: DsOrigin;                              // Fichier d'origine (LIKEREC, EXTNAME), hérité par LIKEDS
  length?: number;                                // LEN(n) déclaré (octets) ; sinon la fin de la dernière sous-zone
  root: number;                                   // Filiation : deux DS liées par LIKEDS ont la même racine
}
