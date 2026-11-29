// Matchers Vitest pour RPGLE : toEqualRpg et toThrowRpg

// Retire les zéros de fin de la partie décimale ('0.30' -> '0.3', '0.00' -> '0')
function normalize(text) {
  let s = String(text).trim();
  if (s.includes('.')) s = s.replace(/0+$/, '').replace(/\.$/, '');
  if (s === '-0') s = '0';
  return s;
}

function significantDigits(normalized) {
  const digits = normalized.replace(/^-/, '').replace('.', '').replace(/^0+/, '');
  return digits.length;
}

function toEqualRpg(actual, expected) {
  if (typeof actual === 'number') {
    const wanted = normalize(expected);
    if (significantDigits(wanted) > 15) {
      throw new Error(`toEqualRpg : précision non garantie, l'attendu "${wanted}" dépasse 15 chiffres significatifs (le moteur stocke les décimaux en nombre JS)`);
    }
    const got = String(actual);
    return {
      pass: got === wanted,
      message: () => `valeur RPG attendue "${wanted}", obtenue "${got}"`,
    };
  }
  const wanted = String(expected);
  return {
    pass: actual === wanted,
    message: () => `valeur RPG attendue "${wanted}", obtenue "${actual}"`,
  };
}

function statusText(status) {
  return String(status).padStart(5, '0');
}

function checkThrown(error, status) {
  const wanted = statusText(status);
  if (error === undefined) {
    return { pass: false, message: () => `erreur RPG de statut ${wanted} attendue, mais rien n'a été levé` };
  }
  if (!error || typeof error.status !== 'number') {
    return { pass: false, message: () => `erreur RPG de statut ${wanted} attendue, mais l'erreur levée est sans code d'état : ${error && error.message}` };
  }
  const got = statusText(error.status);
  return {
    pass: got === wanted,
    message: () => `statut RPG attendu "${wanted}", obtenu "${got}"`,
  };
}

function toThrowRpg(fn, status) {
  let result;
  try {
    result = fn();
  } catch (error) {
    return checkThrown(error, status);
  }
  if (result && typeof result.then === 'function') {
    return result.then(
      () => checkThrown(undefined, status),
      (error) => checkThrown(error, status),
    );
  }
  return checkThrown(undefined, status);
}

module.exports = { toEqualRpg, toThrowRpg };
