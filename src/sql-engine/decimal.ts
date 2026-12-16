// Arithmétique décimale exacte sur la représentation à 15 chiffres significatifs des valeurs (comme exact() de evaluate.ts) :
// 0.1 + 0.2 ou 2.675 ne portent pas de résidu binaire. Valeur = digits / 10^scale, scale >= 0.
export type Scaled = { digits: bigint; scale: number };

export function toScaled(x: number): Scaled {
  const [mantissa, exponent] = x.toExponential(14).split('e');
  let digits = BigInt(mantissa.replace('.', ''));
  let scale = 14 - Number(exponent);
  while (scale > 0 && digits % 10n === 0n) { digits /= 10n; scale--; }
  if (scale < 0) { digits *= 10n ** BigInt(-scale); scale = 0; }
  return { digits, scale };
}

export const fromScaled = (v: Scaled): number => Number(`${v.digits}e-${v.scale}`);

const pow10 = (n: number): bigint => 10n ** BigInt(n);
const abs = (n: bigint): bigint => (n < 0n ? -n : n);
const significantDigits = (n: bigint): number => {
  let s = abs(n).toString();
  s = s.replace(/0+$/, '');
  return s.length;
};

// a / b tronqué à `scale` décimales ; undefined si le quotient exige plus de 15 chiffres significatifs (b non nul)
export function decimalDivide(a: number, b: number, scale: number): number | undefined {
  const x = toScaled(a);
  const y = toScaled(b);
  const q = (x.digits * pow10(y.scale + scale)) / (y.digits * pow10(x.scale));
  return significantDigits(q) > 15 ? undefined : fromScaled({ digits: q, scale });
}

// Reste de la division tronquée (signe du premier argument), b non nul
export function decimalMod(a: number, b: number): number {
  const x = toScaled(a);
  const y = toScaled(b);
  const scale = Math.max(x.scale, y.scale);
  const r = (x.digits * pow10(scale - x.scale)) % (y.digits * pow10(scale - y.scale));
  return fromScaled({ digits: r, scale });
}

// Arrondi (demi en s'éloignant de zéro) ou troncature à `places` décimales (négatif : à gauche de la virgule)
export function roundTo(a: number, places: number, mode: 'round' | 'trunc'): number {
  const x = toScaled(a);
  if (places >= x.scale) return a;
  const divisor = pow10(x.scale - places);
  let q = x.digits / divisor;
  if (mode === 'round' && abs(x.digits % divisor) * 2n >= divisor) q += x.digits < 0n ? -1n : 1n;
  return places >= 0 ? fromScaled({ digits: q, scale: places }) : fromScaled({ digits: q * pow10(-places), scale: 0 });
}
