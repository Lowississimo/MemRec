const test = require('node:test');
const assert = require('node:assert/strict');
const K = require('../src/core/keys.js');

const ev = (code, mods = {}) => ({ code, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...mods });

test('one key or one modifier plus a key, never two modifiers', () => {
  assert.equal(K.fromEvent(ev('KeyR')), 'KeyR');
  assert.equal(K.fromEvent(ev('KeyR', { ctrlKey: true })), 'Ctrl+KeyR');
  assert.equal(K.fromEvent(ev('KeyR', { metaKey: true })), 'Ctrl+KeyR');
  assert.equal(K.fromEvent(ev('KeyR', { ctrlKey: true, shiftKey: true })), null);
  assert.equal(K.fromEvent(ev('ShiftLeft', { shiftKey: true })), null); // a lone modifier
  assert.equal(K.fromEvent(ev('Space')), null);
  assert.equal(K.parse('Ctrl+Shift+KeyR'), null);
  assert.deepEqual(K.parse('Alt+Digit3'), { mod: 'Alt', code: 'Digit3' });
});

test('reserved and broken shortcuts are refused; YouTube keys only warned about', () => {
  assert.equal(K.problem('Ctrl+KeyZ'), 'reserved');
  assert.equal(K.problem('Ctrl+KeyW'), 'reserved');
  assert.equal(K.problem('Meta+KeyR'), 'invalid');
  assert.equal(K.problem('KeyJ'), null);
  assert.equal(K.isYoutubeKey('KeyJ'), true);
  assert.equal(K.isYoutubeKey('KeyR'), false);
});

test('sanitizeKeys keeps good shortcuts and fixes the rest', () => {
  assert.deepEqual(K.sanitizeKeys(undefined), { ...K.DEFAULT_KEYS });
  const keys = K.sanitizeKeys({ mark: 'Alt+KeyR', loop: 'Alt+KeyR', cycle: 'Ctrl+KeyZ', flag: 42 });
  assert.equal(keys.mark, 'Alt+KeyR');
  assert.equal(keys.loop, 'KeyE'); // repeated: back to the default
  assert.equal(keys.cycle, 'KeyG'); // reserved
  assert.equal(keys.flag, 'KeyB');
  // A default already taken by another action leaves this one without a key.
  const swapped = K.sanitizeKeys({ mark: 'KeyE', loop: 'Shift+KeyQ', chain: 'Shift+KeyE' });
  assert.equal(swapped.mark, 'KeyE');
  assert.equal(swapped.loop, 'Shift+KeyQ');
  assert.equal(K.sanitizeKeys({ mark: 'KeyE' }).loop, ''); // its default E is taken
});

test('actionFor and labels', () => {
  const keys = { ...K.DEFAULT_KEYS };
  assert.equal(K.actionFor(keys, ev('KeyE')), 'loop');
  assert.equal(K.actionFor(keys, ev('KeyE', { shiftKey: true })), 'chain');
  assert.equal(K.actionFor(keys, ev('KeyE', { altKey: true })), null);
  assert.equal(K.takenBy(keys, 'KeyG', 'mark'), 'cycle');
  assert.equal(K.label('Shift+KeyE'), 'Shift + E');
  assert.equal(K.label('Comma'), ',');
  assert.equal(K.label('KeyQ', (code) => (code === 'KeyQ' ? 'a' : '')), 'A'); // AZERTY
});
