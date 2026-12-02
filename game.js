(function () {
  "use strict";

  const T = globalThis.GLTactics;
  const PASSKEY_AUTH_ENABLED = true;
  const get = id => document.getElementById(id);
  let storage;
  try { storage = window.localStorage; } catch {}
  const saves = createGLSaveStore(T, storage);
  const preferences = saves.loadOptions();
  const board = get("board");
  const ctx = board.getContext("2d", { alpha: false });
  const battle = createGLBattle(get("battle"), get("battle-view"), get("battle-summary"));
  const resultDialog = get("result");
  const missionScreen = get("mission-screen");
  const hangarScreen = get("intermission");
  const hangar = createGLIntermission(hangarScreen, launchMission);
  const missionBgm = get("mission-bgm");
  const prologueBgm = get("prologue-bgm");
  const advantageBgm = get("advantage-bgm");
  const hangarBgm = get("hangar-bgm");
  const battleBgm = get("battle-bgm");
  const startBgm = get("mission-start-bgm");
  const completeBgm = get("mission-complete-bgm");
  const failedBgm = get("mission-failed-bgm");
  const jingles = [startBgm, completeBgm, failedBgm];
  let cue = null;
  const bgmButtons = ["bgm-toggle", "hangar-bgm-toggle"];
  const bgmPlayer = createGLBgmPlayer([missionBgm, prologueBgm, advantageBgm, hangarBgm, battleBgm, ...jingles], handleBgmError);
  const CELL = 40, OFFSET = 26;
  const timeLabels = { dawn: "早朝", day: "昼", dusk: "夕方", night: "夜" };
  const DAMAGE_LIFETIME = 1050;
  const DAMAGE_SLOTS = [[0, 0], [-44, 14], [44, 14], [-30, -24], [30, -24]];
  const tones = { ally: "#8cc7d9", enemy: "#eb927c", escort: "#f2c276" };
  const pause = duration => new Promise(resolve => setTimeout(resolve, duration));
  let game = T.createGame();
  let deployed = false;
  let selectedId = "E", cursor = game.units.E.pos, hovered = null;
  let aiming = false, busy = false, showingCinematics = preferences.cinematics, withSound = preferences.sound, showThreat = false;
  let pendingMove = null;
  let reachable = null, firingRange = [], targets = [], threat = new Map();
  let visible = new Set(), contacts = new Set();
  let bgmEnabled = preferences.bgm;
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
    if (showThreat && !aiming) {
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
    if (aiming) {
      const targetPositions = new Set(targets.map(unit => unit.pos));
      for (const pos of firingRange) {
        const [x, y] = at(pos);
        const isTarget = targetPositions.has(pos);
        rect(ctx, x + 2, y + 2, CELL - 3, CELL - 3, isTarget ? "#d4383cb8" : "#ef51514d");
        outline(x, y, isTarget ? "#ff8b80" : "#ea777790", isTarget ? 3 : 1, 2);
      }
    }
    for (const unit of Object.values(game.units)) {
      if (unit.hp <= 0) continue;
      if (pendingMove?.id === unit.id) drawUnit(selectedUnit());
      else if (visible.has(unit.pos)) drawUnit(unit);
    }
    const selected = selectedUnit();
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

  function selectedUnit() {
    const unit = game.units[selectedId];
    return pendingMove ? { ...unit, pos: pendingMove.to } : unit;
  }

  function update() {
    visible = T.visibility(game, "ally");
    const observed = T.living(game, T.enemyIds).filter(unit => visible.has(unit.pos));
    for (const unit of observed) if (!contacts.has(unit.id)) writeLog("索敵で" + unit.name + "を発見。");
    contacts = new Set(observed.map(unit => unit.id));
    if (game.units[selectedId]?.side === "enemy" && !contacts.has(selectedId)) selectedId = null;
    const selected = selectedUnit();
    const canAct = playerPhase() && T.playerCanAct(game, selected);
    const canFire = canAct && Boolean(selected.power && selected.ammo);
    reachable = canAct && !pendingMove && !selected.moved ? T.movement(game, selected, "ally", visible) : null;
    if (!canFire) aiming = false;
    firingRange = aiming ? T.CELLS.filter(pos => T.clearShot(selected.pos, pos)) : [];
    targets = aiming ? T.targetsFor(game, selected, visible) : [];
    threat = showThreat ? T.threatened(game, visible) : new Map();
    get("turn").textContent = String(game.turn).padStart(2, "0");
    get("mission-time").textContent = timeLabels[T.timeForTurn(game.turn)];
    const phase = get("phase");
    phase.textContent = game.result ? "作戦終了" : game.phase === "enemy" ? "敵フェイズ" : "味方フェイズ";
    phase.classList.toggle("enemy-phase", game.phase === "enemy");
    get("enemy-count").textContent = "敵 発見 " + observed.length + " / 残り " + T.living(game, T.enemyIds).length;
    get("end-turn").disabled = !playerPhase() || Boolean(pendingMove);
    get("restart").disabled = busy || Boolean(pendingMove);
    get("mission-save").disabled = busy || Boolean(pendingMove);
    get("hangar-return").disabled = busy || Boolean(pendingMove);
    get("attack").disabled = !canFire;
    get("attack").setAttribute("aria-pressed", String(aiming));
    get("wait").disabled = !canAct;
    get("cancel-move").hidden = !pendingMove;
    for (const [id, button] of rosterButtons) {
      const unit = game.units[id];
      button.disabled = busy || unit.hp <= 0 || Boolean(pendingMove && id !== selectedId);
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
      busy ? "戦闘結果を再生中です。" :
      aiming ? (targets.length ? "濃い赤の敵を選んで攻撃。" : "赤は射程内。攻撃できる敵がいません。") :
      pendingMove ? "仮移動中。攻撃か待機で確定。" :
      !selected || selected.side === "enemy" ? "味方を選ぶと行動できます。" :
      selected.spent ? "この機体は行動済みです。" :
      reachable ? "青いマスを選んで移動。" :
      selected.id === "E" ? "エリーは移動と待機ができます。" :
      canFire ? "「攻撃」で射程を確認できます。" : "射撃できません。";
    get("hint").textContent = notice || guidance;
    updateTerrainReadout();
    drawBoard();
  }

  function select(unit) {
    if (busy || pendingMove) return;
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
        cue = null;
        syncBgm(battleBgm, { fromStart: true });
        await battle.play(combat, withSound, {
          time: T.timeForTurn(game.turn), terrain: T.ground(pos), neighbors: T.surroundingGround(pos)
        });
      } catch (error) {
        console.error("戦闘演出", error);
        battle.stop();
      } finally {
        if (!game.result) syncBgm();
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
    playJingle(won ? completeBgm : failedBgm);
  }

  function commitMove() {
    if (!pendingMove) return;
    const { id, to } = pendingMove;
    pendingMove = null;
    T.movePlayer(game, id, to);
    const unit = game.units[id];
    cursor = unit.pos;
    if (unit.pos === to) writeLog(`${unit.name}が ${T.label(to)} に移動。`);
    else writeLog(`進路が塞がれ、${unit.name}は ${T.label(unit.pos)} で停止。`);
  }

  function cancelMove() {
    if (!pendingMove) return;
    pendingMove = null;
    cursor = game.units[selectedId].pos;
    aiming = false;
    notice = "";
    update();
    board.focus({ preventScroll: true });
  }

  async function strike(target) {
    if (!playerPhase() || !targets.includes(target)) return;
    commitMove();
    const combat = T.attackPlayer(game, selectedId, target.id, visible);
    if (!combat) {
      T.waitPlayer(game, selectedId);
      aiming = false;
      notice = "停止位置から射撃できなかったため、待機しました。";
      writeLog(notice);
      update();
      autosave();
      return;
    }
    busy = true;
    aiming = false;
    notice = "";
    update();
    await showCombat(combat);
    busy = false;
    update();
    autosave();
    if (game.result) showResult();
    else {
      syncBgm();
      board.focus({ preventScroll: true });
    }
  }

  function chooseTile(pos) {
    if (busy || pos === null) return;
    cursor = pos;
    const occupant = visible.has(pos) ? T.unitAt(game, pos) : null;
    if (aiming && targets.includes(occupant)) {
      void strike(occupant);
      return;
    }
    if (aiming || pendingMove) {
      update();
      return;
    }
    if (playerPhase() && !occupant && reachable?.costs.has(pos)) {
      pendingMove = { id: selectedId, to: pos };
      notice = "";
      update();
      return;
    }
    select(occupant);
  }

  async function endTurn() {
    if (!playerPhase() || pendingMove) return;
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
    autosave();
    if (game.result) showResult();
    else {
      syncBgm();
      board.focus({ preventScroll: true });
    }
  }

  function resetBoard(next = null, log = ["作戦開始。エリーを護衛し、敵ABFを全機撃破せよ。"]) {
    if (resultDialog.open) resultDialog.close();
    pendingMove = null;
    game = next ?? T.createGame();
    selectedId = "E";
    cursor = game.units.E.pos;
    aiming = false;
    hovered = null;
    damagePopups = [];
    cancelAnimationFrame(damageFrame);
    damageFrame = 0;
    const seen = T.visibility(game, "ally");
    contacts = new Set(next ? T.living(game, T.enemyIds).filter(unit => seen.has(unit.pos)).map(unit => unit.id) : []);
    notice = "";
    get("log").replaceChildren();
    for (const line of [...log].reverse()) writeLog(line);
    update();
  }

  function launchMission() {
    const fresh = !deployed || Boolean(game.result);
    if (game.result) resetBoard();
    deployed = true;
    hangarScreen.hidden = true;
    missionScreen.hidden = false;
    window.scrollTo(0, 0);
    autosave();
    if (fresh) void missionIntro();
    else {
      syncBgm();
      board.focus({ preventScroll: true });
    }
  }

  async function missionIntro() {
    const intro = get("mission-intro");
    intro.hidden = false;
    missionScreen.inert = true;
    busy = true;
    update();
    playJingle(startBgm);
    await pause(2400);
    intro.hidden = true;
    missionScreen.inert = false;
    busy = false;
    update();
    board.focus({ preventScroll: true });
  }

  function restartMission() {
    if (busy || pendingMove) return;
    cue = null;
    resetBoard();
    deployed = false;
    launchMission();
  }

  function returnToHangar() {
    if (busy || pendingMove) return;
    cue = null;
    if (resultDialog.open) resultDialog.close();
    hangar.refresh(game, deployed);
    missionScreen.hidden = true;
    hangarScreen.hidden = false;
    syncBgm();
    autosave();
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
    } else if (event.key === "Escape") {
      if (aiming) {
        aiming = false;
        notice = "";
        update();
      } else cancelMove();
    }
  });

  get("attack").addEventListener("click", () => {
    if (get("attack").disabled) return;
    aiming = !aiming;
    notice = "";
    update();
    if (aiming) board.focus({ preventScroll: true });
  });
  get("cancel-move").addEventListener("click", cancelMove);
  get("wait").addEventListener("click", () => {
    if (!playerPhase() || get("wait").disabled) return;
    commitMove();
    if (!T.waitPlayer(game, selectedId)) return;
    aiming = false;
    notice = "";
    writeLog(game.units[selectedId].name + "が待機。");
    update();
    autosave();
  });
  get("end-turn").addEventListener("click", () => void endTurn());
  get("skip").addEventListener("click", battle.stop);
  get("restart").addEventListener("click", restartMission);
  get("retry").addEventListener("click", restartMission);
  get("hangar-return").addEventListener("click", returnToHangar);
  get("result-return").addEventListener("click", returnToHangar);
  get("review").addEventListener("click", () => resultDialog.close());
  resultDialog.addEventListener("close", () => {
    if (cue === completeBgm || cue === failedBgm) {
      cue = null;
      syncBgm();
    } else if (cue === null) syncBgm();
  });

  function toggle(id, on, caption) {
    const button = get(id);
    button.setAttribute("aria-pressed", String(on));
    if (caption) button.textContent = caption;
  }
  get("cinematics").addEventListener("click", () => {
    showingCinematics = !showingCinematics;
    updatePreferences();
  });
  function updateBgmButtons() {
    for (const id of bgmButtons) toggle(id, bgmEnabled, bgmEnabled ? "BGM ON" : "BGM OFF");
  }

  function mapTrack() {
    const enemies = T.living(game, T.enemyIds).length;
    const grants = T.living(game, ["R", "A", "B"]).filter(unit => unit.ammo > 0).length;
    return enemies > 0 && enemies < grants ? advantageBgm : missionBgm;
  }

  function sceneTrack() {
    if (!missionScreen.hidden && !resultDialog.open) return mapTrack();
    return hangarScreen.hidden ? null : hangarBgm;
  }

  function syncBgm(track = cue ?? sceneTrack(), options) {
    bgmPlayer.select(bgmEnabled ? track : null, options);
  }

  function playJingle(track) {
    cue = bgmEnabled ? track : null;
    syncBgm(cue, { fromStart: true });
  }
  for (const track of jingles) track.addEventListener("ended", () => {
    if (cue === track) {
      cue = null;
      syncBgm();
    }
  });

  function handleBgmError(error) {
    bgmEnabled = false;
    updateBgmButtons();
    if (hangarScreen.hidden) writeLog("BGMを再生できませんでした。");
    console.error("BGM", error);
  }
  for (const id of bgmButtons) {
    get(id).addEventListener("click", () => {
      bgmEnabled = !bgmEnabled;
      if (!bgmEnabled) cue = null;
      updatePreferences();
      syncBgm();
    });
  }
  get("sound").addEventListener("click", () => {
    withSound = !withSound;
    if (withSound) {
      try { battle.enableSound(); } catch (error) { console.error("効果音", error); }
    }
    updatePreferences();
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
  function refreshPreferenceButtons() {
    updateBgmButtons();
    toggle("sound", withSound, "効果音 " + (withSound ? "ON" : "OFF"));
    toggle("cinematics", showingCinematics, "戦闘演出 " + (showingCinematics ? "ON" : "OFF"));
  }

  function updatePreferences() {
    refreshPreferenceButtons();
    return saves.saveOptions({ bgm: bgmEnabled, sound: withSound, cinematics: showingCinematics });
  }

  resetBoard();
  hangar.refresh(game, deployed);
  refreshPreferenceButtons();

  const titleScreen = get("title-screen");
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  let startingGame = false;
  const prologue = createGLPrologue(get("prologue"), {
    fadeAudio(seconds) { syncBgm(null, { fadeToSilence: seconds * 1000 }); },
    pauseAudio() { if (bgmEnabled) prologueBgm.pause(); },
    resumeAudio() { if (bgmEnabled) void prologueBgm.play().catch(() => {}); }
  });
  let titleStartAt = performance.now();
  let titleFrame = 0;
  const passkeyConsole = PASSKEY_AUTH_ENABLED
    ? createGLPasskeyConsole(get("passkey-screen"), { onBack: showTitle, onGranted: showTitle })
    : null;
  const saveDialog = get("save-dialog");
  const optionsDialog = get("options-dialog");
  const manualSlots = [1, 2, 3];

  function snapshot() {
    return { game, deployed, screen: missionScreen.hidden ? "hangar" : "mission",
      log: [...get("log").children].map(item => item.textContent) };
  }

  function autosave() {
    if (!busy) saves.save("auto", snapshot());
  }

  function hideTitle() {
    cancelAnimationFrame(titleFrame);
    titleScreen.hidden = true;
  }

  function unlockGameAudio() {
    if (withSound) {
      try { battle.enableSound(); } catch (error) { console.error("効果音", error); }
    }
  }

  function restore(saved) {
    if (!saved) return;
    hideTitle();
    unlockGameAudio();
    deployed = saved.deployed;
    resetBoard(saved.game, saved.log);
    if (saved.screen === "hangar") {
      returnToHangar();
    } else {
      missionScreen.hidden = false;
      window.scrollTo(0, 0);
      syncBgm();
      autosave();
      board.focus({ preventScroll: true });
    }
  }

  function openSlots(mode) {
    if (busy || pendingMove) return;
    get("save-title").textContent = mode === "save" ? "SAVE GAME" : "LOAD GAME";
    const notice = get("save-notice");
    notice.hidden = true;
    const buttons = manualSlots.map(slot => {
      const saved = saves.load(slot);
      const button = document.createElement("button");
      button.type = "button";
      const location = saved?.screen === "hangar" ? "クロウネスト" : "作戦マップ";
      button.textContent = saved
        ? `SLOT ${slot}　${location} / TURN ${saved.game.turn}\n${new Date(saved.savedAt).toLocaleString("ja-JP")}`
        : `SLOT ${slot}　空き`;
      button.disabled = mode === "load" && !saved;
      button.addEventListener("click", () => {
        if (mode === "load") {
          saveDialog.close();
          restore(saved);
        } else {
          if (saved && !window.confirm(`SLOT ${slot} を上書きしますか？`)) return;
          if (saves.save(slot, snapshot())) saveDialog.close();
          else {
            notice.textContent = "保存できませんでした。ブラウザのストレージ設定を確認してください。";
            notice.hidden = false;
          }
        }
      });
      return button;
    });
    get("save-slots").replaceChildren(...buttons);
    saveDialog.showModal();
  }

  function showTitle() {
    const hasMenu = !passkeyConsole || passkeyConsole.isVerified();
    get("title-start").hidden = hasMenu;
    get("title-menu").hidden = !hasMenu;
    titleScreen.classList.toggle("has-menu", hasMenu);
    get("title-continue").disabled = !saves.load("auto");
    get("title-load").disabled = !manualSlots.some(slot => saves.load(slot));
    titleScreen.hidden = false;
    window.scrollTo(0, 0);
    cancelAnimationFrame(titleFrame);
    titleStartAt = performance.now();
    titleFrame = requestAnimationFrame(pulseTitle);
    get(hasMenu ? (get("title-continue").disabled ? "title-new" : "title-continue") : "title-start").focus({ preventScroll: true });
  }

  function pulseTitle(now) {
    const phase = 2 * Math.PI * (now - titleStartAt) / 2000;
    titleScreen.style.setProperty("--title-glow-opacity", reducedMotion.matches ? 1 : .675 + .325 * Math.cos(phase));
    titleFrame = requestAnimationFrame(pulseTitle);
  }
  titleScreen.addEventListener("click", () => {
    if (get("title-start").hidden) return;
    hideTitle();
    passkeyConsole.open();
  });
  get("title-continue").addEventListener("click", () => restore(saves.load("auto")));
  get("title-load").addEventListener("click", () => openSlots("load"));
  get("title-new").addEventListener("click", async () => {
    if (startingGame) return;
    if (saves.load("auto") && !window.confirm("新しく始めるとオートセーブを上書きします。開始しますか？")) return;
    startingGame = true;
    unlockGameAudio();
    syncBgm(prologueBgm, { fromStart: true });
    titleScreen.inert = true;
    titleScreen.classList.add("is-fading");
    if (!reducedMotion.matches) await pause(320);
    hideTitle();
    titleScreen.classList.remove("is-fading");
    titleScreen.inert = false;
    try {
      await prologue.play();
    } catch (error) {
      get("prologue").hidden = true;
      console.warn("プロローグを表示できませんでした。", error);
    }
    startingGame = false;
    deployed = false;
    resetBoard();
    returnToHangar();
  });
  get("title-option").addEventListener("click", () => {
    get("option-bgm").checked = bgmEnabled;
    get("option-sound").checked = withSound;
    get("option-cinematics").checked = showingCinematics;
    get("options-message").textContent = "設定を保存してタイトル画面に戻ります。";
    optionsDialog.showModal();
  });
  get("options-save").addEventListener("click", () => {
    bgmEnabled = get("option-bgm").checked;
    withSound = get("option-sound").checked;
    showingCinematics = get("option-cinematics").checked;
    const saved = updatePreferences();
    optionsDialog.close();
    if (!saved) window.alert("ブラウザに設定を保存できなかったため、このページを開いている間だけ適用します。");
  });
  get("hangar-save").addEventListener("click", () => openSlots("save"));
  get("mission-save").addEventListener("click", () => openSlots("save"));
  get("hangar-title").addEventListener("click", () => {
    autosave();
    hangarScreen.hidden = true;
    cue = null;
    syncBgm();
    showTitle();
  });
  showTitle();
  window.dispatchEvent(new Event("project-gl:ready"));
}());
