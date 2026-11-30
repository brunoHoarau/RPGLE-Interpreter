// Panneau 5b : session worker <-> hôte (vrai Worker, hôte simulé qui répond comme le panneau)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { startSession } = require(path.join(__dirname, '..', 'out', 'interactive', 'session'));

const DISPLAYS = { ECRAN: { formats: { FMT01: { fields: [{ name: 'CODE', usage: 'B', type: 'char(6)', row: 3, col: 10 }] } } } };
const HEAD = 'dcl-f ecran workstn;\n';
const strip = line => line.replace(/^\[DSPLY[^\]]*\]+ /, '');

function contextFolder(displays = DISPLAYS) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rpgle-5b-'));
  fs.writeFileSync(path.join(dir, 'displays.json'), JSON.stringify(displays));
  return dir;
}

// Lance un programme ; onInput(session, screen) joue le panneau ; renvoie le journal des événements
function play(source, { displays, onInput = (s, screen) => s.answer({ key: 'ENTER', fields: {} }), bufferSize } = {}) {
  const events = [];
  let session;
  const done = new Promise(resolve => {
    const end = what => () => resolve(what);
    session = startSession({ source, contextPath: contextFolder(displays), rpgppopt: '*NONE' }, {
      onOutput: line => events.push(`out:${strip(line)}`),
      onScreen: ({ kind, screen }) => {
        events.push(`${kind}:${screen.format}`);
        if (kind === 'input') onInput(session, screen);
      },
      onDone: () => { events.push('done'); end('done')(); },
      onError: message => { events.push(`error:${message}`); end('error')(); },
      onStopped: () => { events.push('stopped'); end('stopped')(); },
    }, bufferSize);
  });
  return done.then(async () => { await session.exited(); return events; });
}

test('session : EXFMT, réponse du panneau, DSPLY dans l\'ordre, fin', { timeout: 20000 }, async () => {
  const events = await play(`${HEAD}dsply 'avant';\nexfmt fmt01;\ndsply code;`,
    { onInput: s => s.answer({ key: 'ENTER', fields: { CODE: 'ab' } }) });
  assert.deepEqual(events, ['out:avant', 'show:FMT01', 'input:FMT01', 'out:AB', 'done']);
});

test('session : WRITE seul montre l\'écran sans attendre', { timeout: 20000 }, async () => {
  assert.deepEqual(await play(`${HEAD}write fmt01;\ndsply 'apres';`), ['show:FMT01', 'out:apres', 'done']);
});

test('session : programme sans écran, DSPLY au fil de l\'eau', { timeout: 20000 }, async () => {
  assert.deepEqual(await play(`dsply 'a';\ndsply 'b';`), ['out:a', 'out:b', 'done']);
});

test('session : fermeture du panneau pendant l\'attente -> erreur, worker terminé, relance possible', { timeout: 30000 }, async () => {
  const events = await play(`${HEAD}exfmt fmt01;\ndsply 'jamais';`, { onInput: s => s.close() });
  assert.deepEqual(events.slice(0, 2), ['show:FMT01', 'input:FMT01']);
  assert.match(events[2], /^error:.*écran fermé par l'utilisateur/);
  assert.equal(events.length, 3);
  assert.deepEqual(await play(`dsply 'encore';`), ['out:encore', 'done']);
});

test('session : stop pendant l\'attente -> arrêté, sans erreur', { timeout: 20000 }, async () => {
  assert.deepEqual(await play(`${HEAD}exfmt fmt01;\ndsply 'jamais';`, { onInput: s => s.stop() }), ['show:FMT01', 'input:FMT01', 'stopped']);
});

test('session : erreur RPG -> message, la sortie précédente est conservée', { timeout: 20000 }, async () => {
  const events = await play(`dcl-s z int(10) inz(0);\ndsply 'avant';\ndsply 1 / z;`);
  assert.equal(events[0], 'out:avant');
  assert.match(events[1], /^error:.*(z[ée]ro|division)/i);
});

test('session : réponse trop grande pour le tampon -> erreur explicite, worker terminé', { timeout: 20000 }, async () => {
  const events = await play(`${HEAD}exfmt fmt01;`, { bufferSize: 16, onInput: s => s.answer({ key: 'ENTER', fields: { CODE: 'x'.repeat(100) } }) });
  assert.deepEqual(events.slice(0, 2), ['show:FMT01', 'input:FMT01']);
  assert.match(events[2], /^error:réponse du panneau trop grande/);
});

test('session : source invalide -> erreur d\'analyse', { timeout: 20000 }, async () => {
  const events = await play('dcl-s ;');
  assert.match(events[0], /^error:/);
});

test('session : un format fenêtre échoue explicitement (rendu non pris en charge dans le panneau)', { timeout: 20000 }, async () => {
  const displays = { ECRAN: { formats: { FWIN: { window: { row: 2, col: 3, height: 5, width: 20 }, fields: [{ name: 'CODE', usage: 'B', type: 'char(6)', row: 1, col: 1 }] } } } };
  const events = await play(`${HEAD}exfmt fwin;`, { displays });
  assert.ok(events.some(e => /^error:.*fenêtre 5250 : rendu dans le panneau non encore pris en charge \(format FWIN\)/.test(e)), events.join('|'));
  assert.ok(!events.some(e => e.startsWith('input:')));
});
