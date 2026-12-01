// Octet AID (touche pressée) de l'INFDS d'un fichier écran, position 369 : codes IBM i
export function aidByte(key: string): string {
  if (key === 'ENTER') return String.fromCharCode(0xF1);
  if (key === 'PAGEUP') return String.fromCharCode(0xF4);    // Roll Down
  if (key === 'PAGEDOWN') return String.fromCharCode(0xF5);  // Roll Up
  const m = /^F(\d{1,2})$/.exec(key);
  const n = m ? Number(m[1]) : 0;
  if (n >= 1 && n <= 12) return String.fromCharCode(0x30 + n);
  if (n >= 13 && n <= 24) return String.fromCharCode(0xB1 + n - 13);
  throw new Error(`Touche ${key} inconnue pour l'octet AID`);
}
