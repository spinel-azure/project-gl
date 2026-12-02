import assert from 'node:assert/strict';
import test from 'node:test';
import '../tactics.js';
import '../game-save.js';
import '../passkey_console.js';

function storage() {
  const data = new Map();
  return {
    getItem: key => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
    removeItem: key => data.delete(key)
  };
}

const tactics = globalThis.GLTactics;

test('autosave and three independent slots restore progressed tactical state', () => {
  const data = storage();
  const save = globalThis.createGLSaveStore(tactics, data);
  const game = tactics.createGame();
  const snapshot = { game, deployed: true, screen: 'mission', log: ['Moved to F10'] };
  tactics.movePlayer(game, 'E', tactics.tile('F10'));
  game.units.E.shield = 9;
  for (const slot of ['auto', 1, 2, 3]) {
    game.turn++;
    assert.equal(save.save(slot, snapshot), true);
  }
  assert.equal(save.save(4, snapshot), false);
  const reopen = globalThis.createGLSaveStore(tactics, data);
  for (const [slot, turn] of [['auto', 2], [1, 3], [2, 4], [3, 5]]) {
    const result = reopen.load(slot);
    assert.equal(result.game.turn, turn);
    assert.equal(result.game.units.E.pos, tactics.tile('F10'));
    assert.equal(result.game.units.E.shield, 9);
    assert.equal(result.game.units.E.moved, true);
    assert.equal(result.screen, 'mission');
    assert.deepEqual(result.log, ['Moved to F10']);
  }
});

test('rejects unstable enemy turns and damaged save data', () => {
  const data = storage();
  const save = globalThis.createGLSaveStore(tactics, data);
  const game = tactics.createGame();
  game.phase = 'enemy';
  assert.equal(save.save('auto', { game, deployed: true, screen: 'mission', log: [] }), false);
  data.setItem('project_gl_save_auto', '{"version":1,"units":{}}');
  assert.equal(save.load('auto'), null);
});

test('options persist independently from saves', () => {
  const data = storage();
  const save = globalThis.createGLSaveStore(tactics, data);
  assert.deepEqual(save.loadOptions(), { bgm: false, sound: false, cinematics: true });
  const options = { bgm: true, sound: true, cinematics: false };
  assert.equal(save.saveOptions(options), true);
  assert.deepEqual(globalThis.createGLSaveStore(tactics, data).loadOptions(), options);
});

test('successful authentication persists a marker, and deleting site data removes it', () => {
  const data = storage();
  const create = globalThis.createGLPasskeyState;
  const first = create('12345678', data);
  first.open();
  assert.equal(first.isVerified(), false);
  for (const digit of '12345678') first.press(digit);
  first.press('submit');
  assert.equal(create('12345678', data).isVerified(), true);
  assert.equal(data.getItem('project_gl_auth_verified'), 'true');
  assert.equal(data.getItem('project_gl_auth_failures'), null);
  data.removeItem('project_gl_auth_verified');
  assert.equal(create('12345678', data).isVerified(), false);
});
