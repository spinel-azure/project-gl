import assert from 'node:assert/strict';
import test from 'node:test';
import '../passkey_console.js';

const createState = globalThis.createGLPasskeyState;
const key = 'project_gl_auth_failures';

function makeStorage() {
  const values = new Map();
  return {
    getItem: name => values.get(name) ?? null,
    setItem: (name, value) => values.set(name, value),
    removeItem: name => values.delete(name)
  };
}

function submit(state, code) {
  for (const digit of code) assert.equal(state.press(digit), true);
  assert.equal(state.press('submit'), true);
}

test('accepts only ASCII digits, requires eight digits, and supports deletion', () => {
  const state = createState('01234567');
  state.open();
  assert.equal(state.press('submit'), false);
  assert.equal(state.press('５'), false);
  assert.equal(state.press('backspace'), false);
  for (const digit of '01234567') assert.equal(state.press(digit), true);
  assert.equal(state.length, 8);
  assert.equal(state.press('8'), false);
  assert.equal(state.press('backspace'), true);
  assert.equal(state.length, 7);
  assert.equal(state.press('submit'), false);
  assert.equal(state.press('clear'), true);
  assert.equal(state.length, 0);
  submit(state, '01234567');
  assert.equal(state.phase, 'granted');
  assert.equal(state.length, 0);
});

test('locks on the third failure, persists after reload, and accepts targeted recovery', () => {
  const storage = makeStorage();
  storage.setItem('other-setting', 'retained');
  let state = createState('12345678', storage);
  state.open();
  submit(state, '00000000');
  assert.equal(state.phase, 'denied');
  assert.equal(state.press('submit'), false);
  assert.equal(storage.getItem(key), '1');
  state.retry();
  assert.equal(state.length, 0);
  submit(state, '00000000');
  assert.equal(state.phase, 'warning');
  assert.equal(storage.getItem(key), '2');

  state = createState('12345678', storage);
  state.open();
  assert.equal(state.phase, 'entry');
  submit(state, '00000000');
  assert.equal(state.phase, 'lockdown');
  assert.equal(state.length, 0);
  assert.equal(state.press('1'), false);
  assert.equal(storage.getItem(key), '3');
  state.open();
  assert.equal(state.phase, 'blocked');
  assert.equal(state.press('submit'), false);

  storage.removeItem(key);
  state.open();
  assert.equal(state.phase, 'entry');
  assert.equal(storage.getItem('other-setting'), 'retained');
});

test('a successful attempt clears stored failures', () => {
  const storage = makeStorage();
  storage.setItem(key, '2');
  const state = createState('12345678', storage);
  state.open();
  submit(state, '12345678');
  assert.equal(state.phase, 'granted');
  assert.equal(storage.getItem(key), null);
  state.open();
  assert.equal(state.phase, 'entry');
});

test('storage write errors retain failures in memory within the page', () => {
  const state = createState('12345678', {
    getItem: () => null,
    setItem() { throw new Error('storage unavailable'); }
  });
  for (const phase of ['denied', 'warning', 'lockdown']) {
    state.open();
    submit(state, '00000000');
    assert.equal(state.phase, phase);
  }
  state.open();
  assert.equal(state.phase, 'blocked');
});
