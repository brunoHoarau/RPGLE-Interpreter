// DDS : mots-clés reconnus par niveau ; tout autre mot-clé est refusé à l'import (jamais ignoré en silence)
export type Level = 'file' | 'record' | 'field' | 'constant' | 'system';

const KEY = /^C[AF]\d\d$/;

const HANDLED: { [level in Level]: string[] } = {
  file: ['DSPSIZ', 'INDARA', 'REF', 'PRINT'],
  record: ['OVERLAY', 'ASSUME', 'USRRSTDSP', 'WINDOW', 'WDWBORDER', 'WDWTITLE',
    'SFL', 'SFLCTL', 'SFLSIZ', 'SFLPAG', 'SFLDSP', 'SFLDSPCTL', 'SFLCLR', 'SFLEND', 'SFLCSRRRN', 'ERRMSG'],
  field: ['SFLRCDNBR', 'REFFLD', 'CHECK', 'VALUES', 'DSPATR', 'COLOR'],
  constant: ['DSPATR', 'COLOR'],
  system: ['DATE', 'TIME', 'EDTCDE', 'DSPATR', 'COLOR'],
};

export function isKnown(level: Level, name: string): boolean {
  return HANDLED[level].includes(name) || ((level === 'file' || level === 'record') && KEY.test(name));
}


// Mots-clés que le modèle sait conditionner par indicateur ; les autres, conditionnés par une autre ligne que leur élément, sont refusés
export const CONDITIONABLE = ['DSPATR', 'COLOR', 'SFLDSP', 'SFLDSPCTL', 'SFLCLR', 'SFLEND', 'ERRMSG'];
