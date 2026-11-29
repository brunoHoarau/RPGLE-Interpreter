// Panneau 5b : canal de réponse partagé entre l'hôte et le worker (SharedArrayBuffer + Atomics)
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { createReplyBuffer, postReply, postClosed, waitReply } = require(path.join(__dirname, '..', 'out', 'interactive', 'channel'));

test('canal : aller-retour d\'un ScreenInput avec accents et lignes', () => {
  const buf = createReplyBuffer();
  const input = { key: 'F3', fields: { LIB: 'Café <b>&' }, lines: [{ rrn: 2, fields: { OPT: '2' } }] };
  postReply(buf, input);
  assert.deepEqual(waitReply(buf), { kind: 'input', input });
});

test('canal : panneau fermé', () => {
  const buf = createReplyBuffer();
  postClosed(buf);
  assert.deepEqual(waitReply(buf), { kind: 'closed' });
});

test('canal : deux réponses successives (l\'état est remis à zéro)', () => {
  const buf = createReplyBuffer();
  postReply(buf, { key: 'ENTER', fields: { A: '1' } });
  assert.equal(waitReply(buf).input.fields.A, '1');
  postReply(buf, { key: 'F5', fields: {} });
  assert.equal(waitReply(buf).input.key, 'F5');
});

test('canal : réponse plus grande que le tampon -> erreur explicite', () => {
  const buf = createReplyBuffer(64);
  assert.throws(() => postReply(buf, { key: 'ENTER', fields: { A: 'x'.repeat(200) } }),
    /réponse du panneau trop grande \(\d+ octets, tampon de \d+ octets\)/);
});
