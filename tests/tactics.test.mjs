import assert from 'node:assert/strict';
import test from 'node:test';
import '../tactics.js';

const tactics = globalThis.GLTactics;
const { tile } = tactics;

test('Mission 01 starts on a 16×16 board with eight units on distinct passable tiles', () => {
  const game = tactics.createGame();
  const units = Object.values(game.units);
  assert.equal(tactics.SIZE, 16);
  assert.equal(tactics.CELLS.length, 256);
  assert.equal(tactics.living(game, tactics.allyIds).length, 4);
  assert.equal(tactics.living(game, tactics.enemyIds).length, 4);
  assert.equal(new Set(units.map(unit => unit.pos)).size, units.length);
  for (const unit of units) {
    assert.ok(tactics.CELLS.includes(unit.pos));
    assert.notEqual(tactics.terrainAt(unit.pos).moveCost, null);
    for (const waypoint of unit.patrol) {
      assert.ok(tactics.CELLS.includes(waypoint));
      assert.notEqual(tactics.terrainAt(waypoint).moveCost, null);
    }
  }
  assert.deepEqual([game.turn, game.phase, game.result], [1, 'player', null]);
});

test('mission time advances every three turns and stays at night', () => {
  const times = Array.from({ length: 12 }, (_, index) => tactics.timeForTurn(index + 1));
  assert.deepEqual(times, ['dawn', 'dawn', 'dawn', 'day', 'day', 'day', 'dusk', 'dusk', 'dusk', 'night', 'night', 'night']);
  assert.equal(tactics.timeForTurn(100), 'night');
});

test('movement charges for rocky ground and excludes mountains and occupied tiles', () => {
  const game = tactics.createGame();
  const ellie = game.units.E;
  const paths = tactics.movement(game, ellie);
  assert.deepEqual(tactics.pathTo(paths.previous, ellie.pos, tile('F10')), [tile('G10'), tile('F10')]);
  assert.equal(paths.costs.get(tile('F10')), 2);
  assert.equal(paths.costs.has(tile('I8')), false);
  assert.equal(paths.costs.has(game.units.R.pos), false);
  assert.equal(tactics.movePlayer(game, 'E', tile('F10')), true);
  assert.equal(tactics.movePlayer(game, 'E', tile('G10')), false);
});

test('sensors use Manhattan distance and Ellie cannot attack', () => {
  for (const [id, range] of [['R', 3], ['A', 2], ['B', 2], ['E', 4]]) {
    const game = tactics.createGame();
    for (const allyId of tactics.allyIds) {
      if (allyId !== id) game.units[allyId].hp = 0;
    }
    game.units[id].pos = tile('H8');
    assert.equal(game.units[id].sensor, range);
    const visible = tactics.visibility(game, 'ally');
    assert.equal(visible.size, 1 + 2 * range * (range + 1));
    assert.equal(visible.has(tile('H' + (8 + range))), true);
    assert.equal(visible.has(tile('I' + (8 + range))), false);
    if (id === 'E') {
      assert.equal(tactics.targetsFor(game, game.units.E).length, 0);
      assert.equal(tactics.attackPlayer(game, 'E', '1'), null);
    }
  }
});

test('mountains block shots within the normal three-tile range', () => {
  assert.equal(tactics.clearShot(tile('B4'), tile('D4')), false);
  assert.equal(tactics.clearShot(tile('F10'), tile('G10')), true);
  assert.equal(tactics.clearShot(tile('A1'), tile('E1')), false);
});

test('Raven fires three hits for 1.5× damage while spending one ammo', () => {
  const game = tactics.createGame();
  game.units.R.pos = tile('L10');
  game.units['1'].pos = tile('K10');
  const result = tactics.attackPlayer(game, 'R', '1');
  assert.ok(result);
  assert.equal(result.damage, 33);
  assert.deepEqual(result.hits.map(hit => hit.damage), [11, 11, 11]);
  assert.equal(game.units.R.ammo, 5);
  assert.equal(tactics.attackPlayer(game, 'R', '1'), null);
});

test('Ellie’s shield absorbs the entire hit that breaks it', () => {
  const game = tactics.createGame();
  game.phase = 'enemy';
  game.units.E.pos = tile('K10');
  game.units['1'].pos = tile('K9');
  game.units.E.shield = 1;
  const result = tactics.actEnemy(game, '1').combat;
  assert.ok(result);
  assert.equal(result.defender.id, 'E');
  assert.equal(result.shieldAfter, 0);
  assert.equal(result.shieldDamage, 1);
  assert.equal(result.damage, 0);
  const next = tactics.actEnemy(game, '1').combat;
  assert.ok(next.damage > 0);
});

test('the next player phase resets actions and running out of ammo ends the mission', () => {
  const game = tactics.createGame();
  tactics.waitPlayer(game, 'R');
  tactics.movePlayer(game, 'E', tile('F10'));
  game.phase = 'enemy';
  tactics.finishEnemyPhase(game);
  assert.deepEqual([game.turn, game.phase, game.units.R.spent, game.units.E.moved], [2, 'player', false, false]);
  for (const id of ['R', 'A', 'B']) game.units[id].ammo = 0;
  game.phase = 'enemy';
  tactics.finishEnemyPhase(game);
  assert.equal(game.result, 'ammo');
});

test('a committed move can reveal a target without making it eligible for the pending attack', () => {
  const game = tactics.createGame();
  game.units.E.pos = tile('P16');
  game.units.R.pos = tile('F10');
  game.units['1'].pos = tile('J10');
  const beforeMove = tactics.visibility(game, 'ally');
  assert.equal(beforeMove.has(tile('J10')), false);

  assert.equal(tactics.movePlayer(game, 'R', tile('G10')), true);
  assert.ok(tactics.targetsFor(game, game.units.R).includes(game.units['1']));
  assert.equal(tactics.attackPlayer(game, 'R', '1', beforeMove), null);
  assert.equal(game.units.R.ammo, 6);
  assert.equal(game.units.R.spent, false);
  assert.ok(tactics.attackPlayer(game, 'R', '1'));
});
