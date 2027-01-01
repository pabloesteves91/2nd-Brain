import { test } from 'node:test';
import assert from 'node:assert/strict';
import { encodeNote, decodeNote } from '../js/share-codec.js';

test('Notiz hin und zurück', async () => {
  const note = { text: 'Milch\nBrot', category: 'Einkauf', created_at: '2027-01-01' };
  const back = await decodeNote(await encodeNote(note));
  assert.equal(back.text, note.text);
  assert.equal(back.category, note.category);
  assert.equal(back.created_at, note.created_at);
});

test('Text wird auf 20 000 Zeichen gekürzt', async () => {
  const back = await decodeNote(await encodeNote({ text: 'a'.repeat(25000) }));
  assert.equal(back.text.length, 20000);
});

test('Entpack-Bombe wird abgewiesen', async () => {
  // 2 MB Nullen komprimieren sich winzig, entpacken sich aber weit über das 256-KB-Limit.
  const huge = new Uint8Array(2 * 1024 * 1024);
  const reader = new Blob([huge]).stream().pipeThrough(new CompressionStream('deflate-raw')).getReader();
  const parts = [];
  for (;;) { const { done, value } = await reader.read(); if (done) break; parts.push(value); }
  const b64url = bytes => Buffer.from(bytes).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const code = 'z' + b64url(Buffer.concat(parts.map(Buffer.from)));
  await assert.rejects(() => decodeNote(code), /zu gross/);
});
