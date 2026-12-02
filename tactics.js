(function () {
  "use strict";

  const SIZE = 16;
  const timesOfDay = ["dawn", "day", "dusk", "night"];
  const timeForTurn = turn => timesOfDay[Math.min(Math.floor((turn - 1) / 3), timesOfDay.length - 1)];
  const CELLS = Array.from({ length: SIZE * SIZE }, (_, i) => i);
  const coords = i => [i % SIZE, Math.floor(i / SIZE)];
  const label = i => String.fromCharCode(65 + i % SIZE) + (Math.floor(i / SIZE) + 1);
  const tile = name => name.charCodeAt(0) - 65 + SIZE * (Number(name.slice(1)) - 1);
  const rocks = new Set("D6 E6 F7 G7 H6 G8 E9 H9 K9 L8 F10 M10 N10 D11 E11 I11 H12 D13 L13 O13 H14 I14 F15 M15".split(" ").map(tile));
  const mountains = new Set("C4 D4 E4 D5 E5 I7 J7 K7 I8 J8 J11 K11 I12 J12 K12 J13 C14 D14 D15 M3 N3 N4".split(" ").map(tile));
  const ground = i => mountains.has(i) ? "ridge" : rocks.has(i) ? "rock" : "plain";
  const terrainTypes = {
    plain: Object.freeze({ name: "荒野", moveCost: 1, defense: 0 }),
    rock: Object.freeze({ name: "岩場", moveCost: 2, defense: 5 }),
    ridge: Object.freeze({ name: "岩山", moveCost: null, defense: 0 })
  };
  const terrainAt = i => terrainTypes[ground(i)];
  function distance(a, b) {
    const [x, y] = coords(a);
    const [u, v] = coords(b);
    return Math.abs(x - u) + Math.abs(y - v);
  }
  function surroundingGround(pos) {
    const [x, y] = coords(pos);
    const result = {};
    for (const [direction, dx, dy] of [
      ["NW",-1,-1], ["N",0,-1], ["NE",1,-1], ["W",-1,0],
      ["E",1,0], ["SW",-1,1], ["S",0,1], ["SE",1,1]
    ]) {
      const col = x + dx, row = y + dy;
      if (col >= 0 && col < SIZE && row >= 0 && row < SIZE) result[direction] = ground(row * SIZE + col);
    }
    return result;
  }
  const neighbors = CELLS.map(i => [i - SIZE, i - 1, i + 1, i + SIZE]
    .filter(j => j >= 0 && j < CELLS.length && distance(i, j) === 1));
  const allyIds = ["R", "A", "B", "E"];
  const enemyIds = ["1", "2", "3", "4"];
  const definitions = [
    ["R", "レイヴン", "グラント", "F12", 100, 30, 10, 4],
    ["A", "僚機 A", "グラント", "G13", 100, 30, 10, 4],
    ["B", "僚機 B", "グラント", "E13", 100, 30, 10, 4],
    ["E", "エリー", "ローズイーグル", "G10", 150, 0, 20, 8],
    ["1", "中央先鋒", "敵量産ABF", "K8", 80, 25, 8, 4, "K9 H9 G10"],
    ["2", "中央後続", "敵量産ABF", "N8", 80, 25, 8, 4, "L10 I10 H11"],
    ["3", "南回り", "敵量産ABF", "N14", 80, 25, 8, 4, "K14 H13 G12"],
    ["4", "北回り", "敵量産ABF", "J4", 80, 25, 8, 4, "H5 G8 F10"]
  ];
  const sensorRanges = { E: 4, R: 3 };
  const shields = { E: 10 };
  const volleys = { R: { shots: 3, multiplier: 1.5 } };
  const singleShot = { shots: 1, multiplier: 1 };
  const sensorCells = Object.fromEntries([2, 3, 4].map(range =>
    [range, CELLS.map(pos => CELLS.filter(i => distance(pos, i) <= range))]));

  function createGame() {
    const units = Object.fromEntries(definitions.map(([id, name, frame, start, maxHp, power, defense, mobility, patrol]) => [
      id, { id, name, frame, pos: tile(start), hp: maxHp, maxHp, power, defense, mobility,
        shield: shields[id] ?? 0, maxShield: shields[id] ?? 0, volley: volleys[id] ?? singleShot,
        side: allyIds.includes(id) ? "ally" : "enemy", ammo: power ? 6 : 0, moved: false, spent: false,
        sensor: sensorRanges[id] ?? 2, patrol: patrol ? patrol.split(" ").map(tile) : [], patrolStep: 0 }
    ]));
    return { units, turn: 1, phase: "player", result: null };
  }

  const living = (game, ids) => ids.map(id => game.units[id]).filter(unit => unit.hp > 0);
  const unitAt = (game, pos) => Object.values(game.units).find(unit => unit.hp > 0 && unit.pos === pos);
  function visibility(game, side, except = null) {
    const visible = new Set();
    for (const unit of living(game, side === "ally" ? allyIds : enemyIds)) {
      if (unit === except) continue;
      for (const pos of sensorCells[unit.sensor][unit.pos]) visible.add(pos);
    }
    return visible;
  }

  function blockers(game, unit, viewSide, visible) {
    return new Set(Object.values(game.units)
      .filter(other => other !== unit && other.hp > 0 && (other.side === viewSide || visible.has(other.pos)))
      .map(other => other.pos));
  }

  function search(start, blocked, limit = Infinity, reverse = false) {
    const costs = new Map([[start, 0]]);
    const previous = new Map();
    const queue = [[start, 0]];
    while (queue.length) {
      queue.sort((a, b) => b[1] - a[1]);
      const [i, current] = queue.pop();
      if (costs.get(i) !== current) continue;
      for (const j of neighbors[i]) {
        const stepCost = terrainAt(j).moveCost;
        if (stepCost === null || blocked.has(j)) continue;
        const next = current + (reverse ? terrainAt(i).moveCost : stepCost);
        if (next > limit || next >= (costs.get(j) ?? Infinity)) continue;
        costs.set(j, next);
        previous.set(j, i);
        queue.push([j, next]);
      }
    }
    return { costs, previous };
  }

  function movement(game, unit, viewSide = unit.side, visible = visibility(game, viewSide)) {
    return search(unit.pos, blockers(game, unit, viewSide, visible), unit.mobility);
  }

  function pathTo(previous, start, end) {
    const path = [end];
    while (path[0] !== start) {
      const parent = previous.get(path[0]);
      if (parent === undefined) return [];
      path.unshift(parent);
    }
    return path;
  }

  function followPath(game, unit, paths, destination) {
    for (const pos of pathTo(paths.previous, unit.pos, destination).slice(1)) {
      if (unitAt(game, pos)) break;
      unit.pos = pos;
    }
  }

  function clearShot(a, b) {
    const range = distance(a, b);
    if (range < 1 || range > 3) return false;
    const [x, y] = coords(a);
    const [u, v] = coords(b);
    for (const mountain of mountains) {
      const [mx, my] = coords(mountain);
      let lo = 0, hi = 1;
      for (const [start, end, center] of [[x, u, mx], [y, v, my]]) {
        const ray = end - start;
        if (!ray) {
          if (Math.abs(start - center) > .5) hi = -1;
          continue;
        }
        const first = (center - .5 - start) / ray;
        const second = (center + .5 - start) / ray;
        lo = Math.max(lo, Math.min(first, second));
        hi = Math.min(hi, Math.max(first, second));
      }
      if (lo <= hi) return false;
    }
    return true;
  }

  function playerCanAct(game, unit) {
    return game.phase === "player" && !game.result && unit?.side === "ally" && unit.hp > 0 && !unit.spent;
  }

  function movePlayer(game, id, pos) {
    const unit = game.units[id];
    if (!playerCanAct(game, unit) || unit.moved || pos === unit.pos) return false;
    const paths = movement(game, unit);
    if (!paths.costs.has(pos)) return false;
    followPath(game, unit, paths, pos);
    unit.moved = true;
    return true;
  }

  function damageFor(attacker, defender) {
    const damage = Math.max(1, attacker.power - defender.defense - terrainAt(defender.pos).defense);
    return Math.round(damage * attacker.volley.multiplier);
  }

  function targetsFor(game, unit, visible = visibility(game, unit.side)) {
    if (!unit.power || !unit.ammo) return [];
    const ids = unit.side === "ally" ? enemyIds : allyIds;
    return living(game, ids).filter(target => visible.has(target.pos) && clearShot(unit.pos, target.pos));
  }

  function resolveAttack(game, attacker, defender) {
    const before = defender.hp;
    const shieldBefore = defender.shield;
    const attackerView = { ...attacker };
    const defenderView = { ...defender };
    attacker.ammo--;
    attacker.spent = true;
    const total = damageFor(attacker, defender);
    const count = attacker.volley.shots;
    const hits = [];
    for (let i = 0; i < count; i++) {
      const portion = Math.floor(total / count) + (i < total % count ? 1 : 0);
      const hp = defender.hp;
      const shield = defender.shield;
      if (shield > 0) defender.shield = Math.max(0, shield - portion);
      else defender.hp = Math.max(0, hp - portion);
      hits.push({ hp, shield, damage: hp - defender.hp, shieldDamage: shield - defender.shield });
    }
    if (game.units.E.hp === 0) game.result = "ellie";
    else if (!living(game, enemyIds).length) game.result = "won";
    return { attacker: attackerView, defender: defenderView, before, after: defender.hp, damage: before - defender.hp,
      shieldBefore, shieldAfter: defender.shield, shieldDamage: shieldBefore - defender.shield, hits };
  }

  function attackPlayer(game, id, targetId, visible) {
    const unit = game.units[id];
    const target = game.units[targetId];
    if (!playerCanAct(game, unit) || !targetsFor(game, unit, visible).includes(target)) return null;
    return resolveAttack(game, unit, target);
  }

  function waitPlayer(game, id) {
    const unit = game.units[id];
    if (!playerCanAct(game, unit)) return false;
    unit.spent = true;
    return true;
  }

  const byDistance = (unit, list) => [...list].sort((a, b) => distance(unit.pos, a.pos) - distance(unit.pos, b.pos));
  function enemyTargets(game, unit, visible) {
    const allies = living(game, allyIds).filter(ally => visible.has(ally.pos));
    const ellie = allies.find(ally => ally.id === "E");
    const grants = byDistance(unit, allies.filter(ally => ally !== ellie));
    if (!ellie) return grants;
    const isolated = grants.every(grant => distance(grant.pos, ellie.pos) >= 4);
    if (unit.id === "1" || (unit.id === "2" && isolated)) return [ellie, ...grants];
    if (unit.id === "2") return [...grants, ellie];
    return byDistance(unit, allies);
  }

  function advance(unit, target, waypoint, reachable, blocked, support) {
    const goals = target ? CELLS.filter(i => !mountains.has(i) && clearShot(i, target.pos) &&
      (support.has(target.pos) || distance(i, target.pos) <= unit.sensor)) :
      blocked.has(waypoint) ? neighbors[waypoint].filter(i => !mountains.has(i)) : [waypoint];
    const gradients = goals.filter(i => !blocked.has(i)).map(i => search(i, blocked, Infinity, true).costs);
    const options = reachable.map(([pos, used]) => ({
      pos, used, left: Math.min(...gradients.map(gradient => gradient.get(pos) ?? Infinity))
    })).sort((a, b) => a.left - b.left || a.used - b.used || a.pos - b.pos);
    return Number.isFinite(options[0]?.left) ? options[0].pos : unit.pos;
  }

  function actEnemy(game, id) {
    const unit = game.units[id];
    if (game.result || game.phase !== "enemy" || unit.hp <= 0) return null;
    const from = unit.pos;
    if (!unit.ammo) return { id, from, to: from, combat: null };
    const visible = visibility(game, "enemy");
    const support = visibility(game, "enemy", unit);
    const targets = enemyTargets(game, unit, visible);
    const blocked = blockers(game, unit, "enemy", visible);
    const paths = search(unit.pos, blocked, unit.mobility);
    const reachable = [...paths.costs];
    const firingPositions = [...reachable].sort(([a, ca], [b, cb]) =>
      Number(rocks.has(b)) - Number(rocks.has(a)) || ca - cb || a - b);
    let firingTile;
    for (const target of targets) {
      const position = firingPositions.find(([i]) => clearShot(i, target.pos) &&
        (support.has(target.pos) || distance(i, target.pos) <= unit.sensor));
      if (!position) continue;
      firingTile = position[0];
      break;
    }
    const waypoint = unit.patrol[unit.patrolStep % unit.patrol.length];
    const firstFlank = (unit.id === "3" || unit.id === "4") && unit.patrolStep === 0;
    const destination = firingTile ?? advance(unit, firstFlank ? null : targets[0], waypoint, reachable, blocked, support);
    followPath(game, unit, paths, destination);
    if (unit.pos === waypoint || (blocked.has(waypoint) && distance(unit.pos, waypoint) === 1)) {
      unit.patrolStep++;
    }
    const target = enemyTargets(game, unit, visibility(game, "enemy"))
      .find(candidate => clearShot(unit.pos, candidate.pos));
    const observed = visibility(game, "ally").has(unit.pos);
    return { id, from, to: unit.pos, observed, combat: target ? resolveAttack(game, unit, target) : null };
  }

  function finishEnemyPhase(game) {
    if (game.phase !== "enemy" || game.result) return;
    const grants = living(game, ["R", "A", "B"]);
    if (!grants.length || !grants.some(unit => unit.ammo > 0)) {
      game.result = grants.length ? "ammo" : "noGrants";
      return;
    }
    game.phase = "player";
    game.turn++;
    for (const unit of living(game, allyIds)) {
      unit.moved = false;
      unit.spent = false;
    }
  }

  function threatened(game, visible = visibility(game, "ally")) {
    const result = new Map();
    for (const unit of living(game, enemyIds)) {
      if (!unit.ammo || !visible.has(unit.pos)) continue;
      const firing = [...movement(game, unit, "ally", visible).costs.keys()];
      for (const i of visible) {
        if (mountains.has(i) || !firing.some(pos => clearShot(pos, i))) continue;
        result.set(i, (result.get(i) || 0) + 1);
      }
    }
    return result;
  }

  globalThis.GLTactics = { SIZE, CELLS, coords, label, tile, ground, terrainAt, surroundingGround, distance, allyIds, enemyIds, createGame, living,
    unitAt, visibility, movement, pathTo, clearShot, playerCanAct, movePlayer, targetsFor, damageFor, attackPlayer, waitPlayer,
    actEnemy, finishEnemyPhase, threatened, timeForTurn };
}());
