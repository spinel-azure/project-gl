(function () {
  "use strict";

  const T = globalThis.GLTactics;
  const PASSKEY_AUTH_ENABLED = true;
  const get = id => document.getElementById(id);
  const board = get("board");
  const ctx = board.getContext("2d", { alpha: false });
  const battle = createGLBattle(get("battle"), get("battle-view"), get("battle-summary"));
  const resultDialog = get("result");
  const missionScreen = get("mission-screen");
  const hangarScreen = get("intermission");
  const hangar = createGLIntermission(hangarScreen, launchMission);
  const missionBgm = get("mission-bgm");
  const hangarBgm = get("hangar-bgm");
  const battleBgm = get("battle-bgm");
  const bgmButtons = ["bgm-toggle", "hangar-bgm-toggle"];
  const bgmPlayer = createGLBgmPlayer([missionBgm, hangarBgm, battleBgm].filter(Boolean), handleBgmError);
  const CELL = 40, OFFSET = 26;
  const DAMAGE_LIFETIME = 1050;
  const DAMAGE_SLOTS = [[0, 0], [-44, 14], [44, 14], [-30, -24], [30, -24]];
  const tones = { ally: "#8cc7d9", enemy: "#eb927c", escort: "#f2c276" };
  const pause = duration => new Promise(resolve => setTimeout(resolve, duration));
  let game = T.createGame();
  let deployed = false;
  let selectedId = "E", cursor = game.units.E.pos, hovered = null;
  let aiming = false, busy = false, showingCinematics = true, withSound = false, showThreat = false;
  let reachable = null, targets = [], threat = new Map();
  let visible = new Set(), contacts = new Set();
  let bgmEnabled = false;
  let damagePopups = [], damageFrame = 0;
  let notice = "";
  let displayedTerrain = null;

  const terrainDefense = value => value > 0 ? "＋" + value : String(value);

  function describeTerrain(pos) {
    const { name, moveCost, defense } = T.terrainAt(pos);
    if (moveCost === null) return name + " ・ 通行不可";
    return defense ? `${name} ・ 移動${moveCost} / 防御${terrainDefense(defense)}` : name;
  }

  function updateTerrainReadout() {
    const pos = hovered ?? cursor;
    if (displayedTerrain === pos) return;
    displayedTerrain = pos;
    const { name, moveCost, defense } = T.terrainAt(pos);
    get("terrain-tile").textContent = T.label(pos);
    get("terrain-name").textContent = name;
    get("terrain-cost").textContent = moveCost ?? "通行不可";
    get("terrain-defense").textContent = moveCost === null ? "—" : terrainDefense(defense);
  }

  function previewTile(pos) {
    hovered = pos;
    updateTerrainReadout();
    drawBoard();
  }

  function at(pos) {
    const [x, y] = T.coords(pos);
    return [OFFSET + x * CELL, OFFSET + y * CELL];
  }

  function rect(context, x, y, width, height, color) {
    context.fillStyle = color;
    context.fillRect(x, y, width, height);
  }

  function polygon(context, points, color) {
    context.beginPath();
    points.forEach(([x, y], i) => i ? context.lineTo(x, y) : context.moveTo(x, y));
    context.closePath();
    context.fillStyle = color;
    context.fill();
  }

  const terrainLayer = document.createElement("canvas");
  terrainLayer.width = board.width;
  terrainLayer.height = board.height;
  const tileContext = terrainLayer.getContext("2d");
  rect(tileContext, 0, 0, board.width, board.height, "#292a22");
  const sand = ["#7b694d", "#806d50", "#79674c", "#826f51", "#77674e", "#816c4f"];
  for (const pos of T.CELLS) {
    const [x, y] = at(pos);
    const terrain = T.ground(pos);
    rect(tileContext, x, y, CELL, CELL, terrain === "ridge" ? "#444237" : terrain === "rock" ? "#89795e" : sand[(pos * 13 + Math.floor(pos / 16) * 17) % sand.length]);
    for (let i = 0; i < 7; i++) {
      const a = (pos * 607 + i * 191) % 38, b = (pos * 203 + i * 117) % 35;
      rect(tileContext, x + a, y + b, i % 3 === 0 ? 3 : 1, 1, i % 2 ? "#241d172e" : "#eedbb640");
    }
    if (terrain === "ridge") {
      polygon(tileContext, [[x + 1, y + 30], [x + 14, y + 9], [x + 22, y + 16],
        [x + 29, y + 5], [x + 39, y + 30], [x + 34, y + 35], [x + 5, y + 36]], "#625c47");
      polygon(tileContext, [[x + 14, y + 9], [x + 19, y + 29], [x + 2, y + 32]], "#807359");
      polygon(tileContext, [[x + 29, y + 5], [x + 31, y + 25], [x + 22, y + 16]], "#8b7c5e");
    } else if (terrain === "rock") {
      polygon(tileContext, [[x + 4, y + 25], [x + 7, y + 16], [x + 18, y + 14], [x + 23, y + 22], [x + 20, y + 28]], "#5c5141");
      polygon(tileContext, [[x + 7, y + 16], [x + 18, y + 14], [x + 20, y + 19], [x + 8, y + 22]], "#b0a182");
      polygon(tileContext, [[x + 25, y + 33], [x + 27, y + 24], [x + 35, y + 23], [x + 38, y + 29], [x + 35, y + 34]], "#675948");
    }
    rect(tileContext, x, y, CELL, 1, "#27291f66");
    rect(tileContext, x, y, 1, CELL, "#27291f66");
  }
  tileContext.font = "bold 17px Consolas, monospace";
  tileContext.textAlign = "center";
  tileContext.textBaseline = "middle";
  tileContext.fillStyle = "#e1cdb1";
  for (let i = 0; i < T.SIZE; i++) {
    tileContext.fillText(String.fromCharCode(65 + i), OFFSET + CELL * (i + .5), 13);
    tileContext.fillText(String(i + 1), 13, OFFSET + CELL * (i + .5));
  }
  const fogLayer = document.createElement("canvas");
  fogLayer.width = terrainLayer.width;
  fogLayer.height = terrainLayer.height;
  const fogContext = fogLayer.getContext("2d");
  fogContext.drawImage(terrainLayer, 0, 0);
  const fogPixels = fogContext.getImageData(OFFSET, OFFSET, T.SIZE * CELL, T.SIZE * CELL);
  for (let i = 0; i < fogPixels.data.length; i += 4) {
    const gray = Math.round((.2126 * fogPixels.data[i] + .7152 * fogPixels.data[i + 1] +
      .0722 * fogPixels.data[i + 2]) * .58 + 11);
    fogPixels.data[i] = fogPixels.data[i + 1] = fogPixels.data[i + 2] = gray;
  }
  fogContext.putImageData(fogPixels, OFFSET, OFFSET);

  function outline(x, y, color, width = 2, inset = 1) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.strokeRect(x + inset, y + inset, CELL - 2 * inset, CELL - 2 * inset);
  }

  function drawUnit(unit) {
    const [x, y] = at(unit.pos);
    const color = unit.id === "E" ? tones.escort : tones[unit.side];
    const acted = unit.side === "ally" && unit.spent && game.phase === "player";
    ctx.save();
    if (acted) ctx.globalAlpha = .67;
    polygon(ctx, [[x + 9, y + 5], [x + 31, y + 5], [x + 35, y + 11], [x + 35, y + 29],
      [x + 29, y + 34], [x + 9, y + 34], [x + 5, y + 29], [x + 5, y + 11]], "#202522");
    rect(ctx, x + 10, y + 6, 20, 3, color);
    rect(ctx, x + 10, y + 29, 20, 3, "#414941");
    rect(ctx, x + 10, y + 29, 20 * unit.hp / unit.maxHp, 3, color);
    if (unit.maxShield) {
      rect(ctx, x + 31, y + 11, 2, 16, "#414941");
      const height = 16 * unit.shield / unit.maxShield;
      rect(ctx, x + 31, y + 27 - height, 2, height, "#9ad8ea");
    }
    ctx.font = "bold 19px Consolas, monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = color;
    ctx.fillText(unit.id, x + 20, y + 20);
    ctx.restore();
  }

  function drawBoard(now = performance.now()) {
    ctx.drawImage(terrainLayer, 0, 0);
    for (const pos of T.CELLS) {
      if (visible.has(pos)) continue;
      const [x, y] = at(pos);
      ctx.drawImage(fogLayer, x, y, CELL, CELL, x, y, CELL, CELL);
    }
    if (showThreat) {
      for (const [pos, count] of threat) {
        const [x, y] = at(pos);
        rect(ctx, x + 1, y + 1, CELL - 1, CELL - 1, `rgba(181,65,49,${Math.min(.45, .13 + count * .06)})`);
        rect(ctx, x + 3, y + 3, count * 3, 2, "#f3a187");
      }
    }
    if (reachable && !aiming) {
      for (const pos of reachable.costs.keys()) {
        if (pos === game.units[selectedId].pos) continue;
        const [x, y] = at(pos);
        rect(ctx, x + 2, y + 2, CELL - 3, CELL - 3, visible.has(pos) ? "#69c3dd36" : "#79a8b419");
        outline(x, y, visible.has(pos) ? "#82c5d49e" : "#7ba8b476", 1, 2);
      }
      if (hovered !== null && reachable.costs.has(hovered)) {
        const path = T.pathTo(reachable.previous, game.units[selectedId].pos, hovered);
        ctx.strokeStyle = "#d0f4ed";
        ctx.lineWidth = 3;
        ctx.beginPath();
        path.forEach((pos, i) => {
          const [x, y] = at(pos);
          if (i) ctx.lineTo(x + CELL / 2, y + CELL / 2);
          else ctx.moveTo(x + CELL / 2, y + CELL / 2);
        });
        ctx.stroke();
      }
    }
    for (const unit of Object.values(game.units)) if (unit.hp > 0 && visible.has(unit.pos)) drawUnit(unit);
    for (const unit of targets) if (aiming) outline(...at(unit.pos), "#ffd18d", 3, 2);
    const selected = game.units[selectedId];
    if (selected?.hp > 0) outline(...at(selected.pos), "#fff0bd", 2, 1);
    if (hovered !== null) outline(...at(hovered), "#f8e1adac", 1, 3);
    for (const popup of damagePopups) {
      const [x, y] = at(popup.pos);
      const [dx, dy] = DAMAGE_SLOTS[popup.slot];
      const baseline = Math.max(24, y + 1 + dy);
      drawGLDamage(ctx, { amount: popup.amount, shield: popup.shield,
        x: Math.max(29, Math.min(board.width - 29, x + CELL / 2 + dx)), y: baseline,
        size: 28, ascent: Math.min(19, baseline - 20), progress: (now - popup.start) / DAMAGE_LIFETIME });
    }
  }

  function animateDamage(now) {
    damagePopups = damagePopups.filter(item => now - item.start < DAMAGE_LIFETIME);
    drawBoard(now);
    damageFrame = damagePopups.length ? requestAnimationFrame(animateDamage) : 0;
  }

  function showMapDamage(combat) {
    if (document.hidden) return;
    const pos = combat.defender.pos;
    const start = performance.now();
    damagePopups = damagePopups.filter(item => start - item.start < DAMAGE_LIFETIME);
    const occupied = new Set(damagePopups.filter(item => item.pos === pos).map(item => item.slot));
    for (const [amount, shield] of [[combat.damage, false], [combat.shieldDamage, true]]) {
      if (!amount) continue;
      let slot = DAMAGE_SLOTS.findIndex((_, index) => !occupied.has(index));
      if (slot < 0) {
        const oldest = damagePopups.findIndex(item => item.pos === pos);
        slot = damagePopups[oldest].slot;
        damagePopups.splice(oldest, 1);
      }
      occupied.add(slot);
      damagePopups.push({ pos, start, slot, amount, shield });
    }
    if (!damageFrame && damagePopups.length) damageFrame = requestAnimationFrame(animateDamage);
  }

  const rosterButtons = new Map();
  for (const id of T.allyIds) {
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.unit = id;
    button.innerHTML = '<span class="unit-badge"></span><span class="unit-label"></span><span class="unit-hp"></span><span class="hp-line"><span></span></span>';
    button.querySelector(".unit-badge").textContent = id;
    button.addEventListener("click", () => select(game.units[id]));
    get("roster").append(button);
    rosterButtons.set(id, button);
  }

  function writeLog(message) {
    const entry = document.createElement("li");
    entry.textContent = message;
    const log = get("log");
    log.prepend(entry);
    if (log.children.length > 35) log.lastElementChild.remove();
    log.scrollTop = 0;
  }

  function playerPhase() {
    return !busy && !game.result && game.phase === "player";
  }

  function update() {
    visible = T.visibility(game, "ally");
    const observed = T.living(game, T.enemyIds).filter(unit => visible.has(unit.pos));
    for (const unit of observed) if (!contacts.has(unit.id)) writeLog("索敵で" + unit.name + "を発見。");
    contacts = new Set(observed.map(unit => unit.id));
    if (game.units[selectedId]?.side === "enemy" && !contacts.has(selectedId)) selectedId = null;
    const selected = game.units[selectedId];
    const canAct = playerPhase() && T.playerCanAct(game, selected);
    reachable = canAct && !selected.moved ? T.movement(game, selected, "ally", visible) : null;
    targets = canAct ? T.targetsFor(game, selected, visible) : [];
    if (!targets.length) aiming = false;
    threat = showThreat ? T.threatened(game, visible) : new Map();
    get("turn").textContent = String(game.turn).padStart(2, "0");
    const phase = get("phase");
    phase.textContent = game.result ? "作戦終了" : game.phase === "enemy" ? "敵フェイズ" : "味方フェイズ";
    phase.classList.toggle("enemy-phase", game.phase === "enemy");
    get("enemy-count").textContent = "敵 発見 " + observed.length + " / 残り " + T.living(game, T.enemyIds).length;
    get("end-turn").disabled = !playerPhase();
    get("restart").disabled = busy;
    get("hangar-return").disabled = busy;
    get("attack").disabled = !targets.length;
    get("attack").setAttribute("aria-pressed", String(aiming));
    get("wait").disabled = !canAct;
    for (const [id, button] of rosterButtons) {
      const unit = game.units[id];
      button.disabled = busy || unit.hp <= 0;
      button.classList.toggle("active", id === selectedId);
      button.classList.toggle("acted", unit.spent);
      button.setAttribute("aria-pressed", String(id === selectedId));
      button.querySelector(".unit-label").textContent = unit.name + (unit.spent && unit.hp > 0 ? " ✓" : "");
      const shieldReadout = unit.maxShield ? (unit.shield > 0 ? " · 盾" + unit.shield : " · 盾破壊") : "";
      button.querySelector(".unit-hp").textContent = unit.hp > 0 ? `${unit.hp}/${unit.maxHp}${shieldReadout}` : "撃破";
      button.querySelector(".hp-line span").style.width = 100 * unit.hp / unit.maxHp + "%";
    }
    if (selected) {
      get("coordinate").textContent = T.label(selected.pos) + "  /  " + describeTerrain(selected.pos);
      get("unit-name").textContent = selected.name + " — " + selected.frame;
      get("unit-stats").textContent = `HP ${selected.hp}/${selected.maxHp}　移動 ${selected.mobility}　索敵 ${selected.sensor}` +
        (selected.power ? `　弾薬 ${selected.ammo}/6` : "　攻撃不可");
    } else {
      get("coordinate").textContent = T.label(cursor) + "  /  " + describeTerrain(cursor);
      get("unit-name").textContent = "マス情報";
      get("unit-stats").textContent = !visible.has(cursor) ? "索敵範囲外" :
        showThreat ? "射撃可能な発見中の敵 " + (threat.get(cursor) || 0) + "機" : "";
    }
    const equipment = get("unit-equipment");
    equipment.textContent = selected?.maxShield ? (selected.shield > 0 ?
      `シールド ${selected.shield}/${selected.maxShield}` : "シールド破壊") :
      selected?.volley.shots === 3 ? "3点バースト · ダメージ1.5倍" : "";
    equipment.hidden = !equipment.textContent;
    const guidance = game.result ? "部隊と戦闘記録を確認できます。" :
      game.phase === "enemy" ? "敵部隊が行動中です。" :
      busy ? "戦闘結果を再生中です。" : aiming ? "枠の付いた敵を選んで射撃。" :
      !selected || selected.side === "enemy" ? "味方を選ぶと行動できます。" :
      selected.spent ? "この機体は行動済みです。" :
      reachable ? "青いマスを選んで移動。" :
      selected.id === "E" ? "エリーは移動と待機ができます。" :
      targets.length ? "「攻撃」で射撃対象を選べます。" : "射撃できる敵がいません。";
    get("hint").textContent = notice || guidance;
    updateTerrainReadout();
    drawBoard();
  }

  function select(unit) {
    if (busy) return;
    selectedId = unit?.id ?? null;
    if (unit) cursor = unit.pos;
    aiming = false;
    notice = "";
    update();
  }

  async function showCombat(combat, observed = true) {
    const attacker = observed ? combat.attacker.name : "未確認機";
    const report = combat.shieldDamage ? "盾 " + combat.shieldDamage + " ダメージ" +
      (combat.shieldAfter === 0 ? "・破壊" : "") + (combat.damage ? " / 本体 " + combat.damage + " ダメージ" : "") :
      combat.damage + "ダメージ";
    writeLog(`${attacker}${combat.hits.length === 3 ? "（バースト）" : ""} → ${combat.defender.name}　${report}${combat.after === 0 ? "・撃破" : ""}`);
    if (observed && showingCinematics && !document.hidden) {
      try {
        const pos = combat.defender.pos;
        if (battleBgm) syncBgm(battleBgm, { fromStart: true });
        await battle.play(combat, withSound, {
          time: get("battle-time").value, terrain: T.ground(pos), neighbors: T.surroundingGround(pos)
        });
      } catch (error) {
        console.error("戦闘演出", error);
        battle.stop();
      } finally {
        if (battleBgm) syncBgm(missionBgm);
      }
    }
    showMapDamage(combat);
    if (game.result && !document.hidden) await pause(620);
  }

  function showResult() {
    const won = game.result === "won";
    get("result-label").textContent = won ? "MISSION COMPLETE" : "MISSION FAILED";
    get("result-title").textContent = won ? "護衛成功" : "任務失敗";
    const lines = {
      won: "敵ABFを全機撃破。黒鴉傭兵団はエリーの救出に成功した。",
      ellie: "ローズイーグルが撃破された。",
      ammo: "生存するグラントの弾薬が尽きた。",
      noGrants: "グラント部隊が全機撃破された。"
    };
    get("result-text").textContent = lines[game.result];
    resultDialog.showModal();
  }

  async function strike(target) {
    if (!playerPhase()) return;
    const combat = T.attackPlayer(game, selectedId, target.id);
    if (!combat) return;
    busy = true;
    aiming = false;
    notice = "";
    update();
    await showCombat(combat);
    busy = false;
    update();
    if (game.result) showResult();
    else board.focus({ preventScroll: true });
  }

  function chooseTile(pos) {
    if (busy || pos === null) return;
    cursor = pos;
    const occupant = visible.has(pos) ? T.unitAt(game, pos) : null;
    if (aiming && targets.includes(occupant)) {
      void strike(occupant);
      return;
    }
    if (!aiming && playerPhase() && !occupant && T.movePlayer(game, selectedId, pos)) {
      const unit = game.units[selectedId];
      cursor = unit.pos;
      notice = unit.pos === pos ? `${unit.name}が ${T.label(pos)} に移動。` :
        `進路上に敵を発見。 ${unit.name}は ${T.label(unit.pos)} で停止。`;
      writeLog(notice);
      update();
      return;
    }
    if (aiming && !occupant) {
      notice = "枠の付いた敵を選んでください。";
      update();
      return;
    }
    select(occupant);
  }

  async function endTurn() {
    if (!playerPhase()) return;
    busy = true;
    game.phase = "enemy";
    aiming = false;
    notice = "";
    writeLog("TURN " + game.turn + "　敵フェイズ");
    update();
    const delay = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 125;
    for (const id of T.enemyIds) {
      if (game.result) break;
      const action = T.actEnemy(game, id);
      if (!action) continue;
      if (action.observed && action.from !== action.to) {
        writeLog(game.units[id].name + "が " + T.label(action.to) + " に移動。");
      }
      update();
      if (delay && !document.hidden) await pause(delay);
      if (action.combat) await showCombat(action.combat, action.observed);
    }
    T.finishEnemyPhase(game);
    busy = false;
    if (!game.result) writeLog("TURN " + game.turn + "　味方フェイズ");
    update();
    if (game.result) showResult();
    else board.focus({ preventScroll: true });
  }

  function restart() {
    if (busy) return;
    if (resultDialog.open) resultDialog.close();
    game = T.createGame();
    selectedId = "E";
    cursor = game.units.E.pos;
    aiming = false;
    hovered = null;
    damagePopups = [];
    cancelAnimationFrame(damageFrame);
    damageFrame = 0;
    contacts = new Set();
    notice = "";
    get("log").replaceChildren();
    writeLog("作戦開始。エリーを護衛し、敵ABFを全機撃破せよ。");
    update();
  }

  function launchMission() {
    if (deployed && game.result) restart();
    deployed = true;
    hangarScreen.hidden = true;
    missionScreen.hidden = false;
    syncBgm();
    window.scrollTo(0, 0);
    board.focus({ preventScroll: true });
  }

  function returnToHangar() {
    if (busy) return;
    if (resultDialog.open) resultDialog.close();
    hangar.refresh(game, deployed);
    missionScreen.hidden = true;
    hangarScreen.hidden = false;
    syncBgm();
    window.scrollTo(0, 0);
    get("intermission-title").focus({ preventScroll: true });
  }

  function point(event) {
    const bounds = board.getBoundingClientRect();
    const x = Math.floor(((event.clientX - bounds.left) * board.width / bounds.width - OFFSET) / CELL);
    const y = Math.floor(((event.clientY - bounds.top) * board.height / bounds.height - OFFSET) / CELL);
    return x >= 0 && x < T.SIZE && y >= 0 && y < T.SIZE ? y * T.SIZE + x : null;
  }

  board.addEventListener("click", event => chooseTile(point(event)));
  board.addEventListener("pointermove", event => {
    const pos = point(event);
    if (pos === hovered || event.pointerType === "touch") return;
    previewTile(pos);
  });
  board.addEventListener("pointerleave", () => previewTile(null));
  board.addEventListener("keydown", event => {
    const deltas = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    if (deltas[event.key]) {
      event.preventDefault();
      const [x, y] = T.coords(cursor);
      const [dx, dy] = deltas[event.key];
      const limit = n => Math.max(0, Math.min(T.SIZE - 1, n));
      cursor = limit(y + dy) * T.SIZE + limit(x + dx);
      previewTile(cursor);
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      chooseTile(cursor);
    } else if (event.key === "Escape" && aiming) {
      aiming = false;
      notice = "";
      update();
    }
  });

  get("attack").addEventListener("click", () => {
    if (!targets.length || busy) return;
    aiming = !aiming;
    notice = "";
    update();
    if (aiming) board.focus();
  });
  get("wait").addEventListener("click", () => {
    if (!playerPhase() || !T.waitPlayer(game, selectedId)) return;
    notice = "";
    writeLog(game.units[selectedId].name + "が待機。");
    update();
  });
  get("end-turn").addEventListener("click", () => void endTurn());
  get("skip").addEventListener("click", battle.stop);
  get("restart").addEventListener("click", restart);
  get("retry").addEventListener("click", restart);
  get("hangar-return").addEventListener("click", returnToHangar);
  get("result-return").addEventListener("click", returnToHangar);
  get("review").addEventListener("click", () => resultDialog.close());

  function toggle(id, on, caption) {
    const button = get(id);
    button.setAttribute("aria-pressed", String(on));
    if (caption) button.textContent = caption;
  }
  get("cinematics").addEventListener("click", () => {
    showingCinematics = !showingCinematics;
    toggle("cinematics", showingCinematics, "戦闘演出 " + (showingCinematics ? "ON" : "OFF"));
  });
  function updateBgmButtons() {
    for (const id of bgmButtons) toggle(id, bgmEnabled, bgmEnabled ? "BGM ON" : "BGM OFF");
  }

  function syncBgm(track = hangarScreen.hidden ? missionBgm : hangarBgm, options) {
    bgmPlayer.select(bgmEnabled ? track : null, options);
  }

  function handleBgmError(error) {
    bgmEnabled = false;
    updateBgmButtons();
    if (hangarScreen.hidden) writeLog("BGMを再生できませんでした。");
    console.error("BGM", error);
  }
  for (const id of bgmButtons) {
    get(id).addEventListener("click", () => {
      bgmEnabled = !bgmEnabled;
      updateBgmButtons();
      syncBgm();
    });
  }
  get("sound").addEventListener("click", () => {
    withSound = !withSound;
    if (withSound) {
      try { battle.enableSound(); } catch (error) { console.error("効果音", error); }
    }
    toggle("sound", withSound, "効果音 " + (withSound ? "ON" : "OFF"));
  });
  get("threat").addEventListener("click", () => {
    showThreat = !showThreat;
    toggle("threat", showThreat);
    update();
  });
  get("zoom").addEventListener("click", () => {
    const viewport = get("board-viewport");
    const zoomed = viewport.classList.toggle("zoomed");
    toggle("zoom", zoomed, zoomed ? "全体表示" : "拡大");
    if (zoomed) {
      const [x, y] = at(cursor);
      viewport.scrollLeft = Math.max(0, x - viewport.clientWidth / 2);
      viewport.scrollTop = Math.max(0, y - viewport.clientHeight / 2);
    }
  });
  restart();
  hangar.refresh(game, deployed);

  const titleScreen = get("title-screen");
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  let titleStartAt = performance.now();
  let titleFrame = 0;
  const passkeyConsole = PASSKEY_AUTH_ENABLED
    ? createGLPasskeyConsole(get("passkey-screen"), { onBack: showTitle, onGranted: returnToHangar })
    : null;

  function showTitle() {
    titleScreen.hidden = false;
    titleStartAt = performance.now();
    titleFrame = requestAnimationFrame(pulseTitle);
    get("title-start").focus({ preventScroll: true });
  }

  function pulseTitle(now) {
    const phase = 2 * Math.PI * (now - titleStartAt) / 2000;
    titleScreen.style.setProperty("--title-opacity", reducedMotion.matches ? 1 : .675 + .325 * Math.cos(phase));
    titleFrame = requestAnimationFrame(pulseTitle);
  }
  titleFrame = requestAnimationFrame(pulseTitle);
  titleScreen.addEventListener("click", () => {
    cancelAnimationFrame(titleFrame);
    titleScreen.hidden = true;
    if (passkeyConsole) passkeyConsole.open();
    else returnToHangar();
  });
}());
