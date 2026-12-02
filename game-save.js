(function () {
  "use strict";

  const prefix = "project_gl";
  const results = [null, "won", "ellie", "ammo", "noGrants"];
  const defaults = { bgm: false, sound: false, cinematics: true };
  const slots = ["auto", 1, 2, 3];
  const between = (value, min, max) => Number.isSafeInteger(value) && value >= min && value <= max;

  globalThis.createGLSaveStore = function (tactics, storage) {
    const saveKey = slot => `${prefix}_save_${slot}`;
    function read(key) {
      try { return JSON.parse(storage?.getItem(key) ?? "null"); }
      catch { return null; }
    }
    function write(key, value) {
      try {
        if (!storage) return false;
        storage.setItem(key, JSON.stringify(value));
        return true;
      } catch { return false; }
    }

    function load(slot) {
      if (!slots.includes(slot)) return null;
      const data = read(saveKey(slot));
      if (!data || data.version !== 1 || typeof data.deployed !== "boolean" ||
          !["hangar", "mission"].includes(data.screen) || (data.screen === "mission" && !data.deployed) ||
          !between(data.turn, 1, Number.MAX_SAFE_INTEGER) || !results.includes(data.result) ||
          !Number.isFinite(data.savedAt) || !Array.isArray(data.log)) return null;

      const game = tactics.createGame();
      const occupied = new Set();
      for (const unit of Object.values(game.units)) {
        const saved = data.units?.[unit.id];
        if (!saved || !tactics.CELLS.includes(saved.pos) || tactics.ground(saved.pos) === "ridge" ||
            !between(saved.hp, 0, unit.maxHp) || !between(saved.shield, 0, unit.maxShield) ||
            !between(saved.ammo, 0, unit.ammo) || !between(saved.patrolStep, 0, Number.MAX_SAFE_INTEGER) ||
            typeof saved.moved !== "boolean" || typeof saved.spent !== "boolean") return null;
        if (saved.hp > 0 && occupied.has(saved.pos)) return null;
        if (saved.hp > 0) occupied.add(saved.pos);
        const { pos, hp, shield, ammo, moved, spent, patrolStep } = saved;
        Object.assign(unit, { pos, hp, shield, ammo, moved, spent, patrolStep });
      }
      game.turn = data.turn;
      game.result = data.result;
      return {
        game, deployed: data.deployed, screen: data.screen, savedAt: data.savedAt,
        log: data.log.filter(line => typeof line === "string").slice(0, 35)
      };
    }

    function save(slot, { game, deployed, screen, log }) {
      if (!slots.includes(slot) || (game.phase !== "player" && !game.result)) return false;
      const units = Object.fromEntries(Object.values(game.units).map(unit => {
        const { id, pos, hp, shield, ammo, moved, spent, patrolStep } = unit;
        return [id, { pos, hp, shield, ammo, moved, spent, patrolStep }];
      }));
      return write(saveKey(slot), {
        version: 1, units, deployed, screen, log, turn: game.turn,
        result: game.result, savedAt: Date.now()
      });
    }

    function loadOptions() {
      const saved = read(`${prefix}_options`);
      return Object.fromEntries(Object.entries(defaults).map(([key, value]) =>
        [key, typeof saved?.[key] === "boolean" ? saved[key] : value]));
    }

    return { load, save, loadOptions, saveOptions: options => write(`${prefix}_options`, options) };
  };
}());
