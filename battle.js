(function () {
  "use strict";

  const W = 960, H = 540;
  const STEP_INTERVAL = .42;
  const WALK_FROM = .18, WALK_TO = 2.32;
  const CONTACT = { left: .34, right: .47 };
  const CUT_FROM = 2.43;
  const FIRE_AT = 2.93, FLIGHT = .22, BURST_INTERVAL = .36;
  const clamp = value => Math.max(0, Math.min(1, value));
  const seed = n => {
    const value = Math.sin(n * 127.1 + 311.7) * 43758.5453;
    return value - Math.floor(value);
  };
  const image = (filename, directory = "assets/") => {
    const bitmap = new Image();
    bitmap.src = directory + filename;
    return bitmap;
  };
  const sprites = { ally: image("abf-ally.png"), enemy: image("abf-enemy.png"), ellie: image("abf-ellie.png") };
  const background = image("wasteland.jpg");
  const portrait = image("raven-cutin.png");
  const roseDirectory = "images/rose_eagle/avif/";
  const rose = {
    shield: { image: image("rose_eagle_motion_01.avif", roseDirectory), cuts: [0, 317, 643, 988, 1356, 1752, 2172], floor: 627 },
    exposed: { image: image("rose_eagle_motion_02.avif", roseDirectory), cuts: [0, 351, 679, 1035, 1409, 1793, 2172], floor: 632 },
    walk: { image: image("rose_eagle_motion_03.avif", roseDirectory), cuts: [0, 365, 734, 1111, 1458, 1820, 2172], floor: 684 }
  };
  const available = img => img.complete && img.naturalWidth > 0;
  const tint = unit => unit.id === "E" ? "#efbc72" : unit.side === "ally" ? "#8fcbd9" : "#df9e9c";
  const anchors = [216, 201, 193, 211, 204, 205];

  function battleShots(combat) {
    return combat.hits.map((hit, index) => {
      const fireAt = FIRE_AT + index * BURST_INTERVAL;
      return { ...hit, index, fireAt, impactAt: fireAt + FLIGHT,
        breaksShield: hit.shieldDamage > 0 && hit.shieldDamage === hit.shield,
        lethal: hit.damage > 0 && hit.damage === hit.hp };
    });
  }

  function createBattle(dialog, canvas, caption) {
    const ctx = canvas.getContext("2d", { alpha: false });
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const stepBuffers = new Map();
    let audio = null;
    let active = null;

    function enableSound() {
      const Audio = window.AudioContext || window.webkitAudioContext;
      if (!Audio) return;
      audio ??= new Audio();
      audio.resume().catch(() => {});
    }

    function playBuffer(buffer, volume, pan = 0) {
      if (audio?.state !== "running") return;
      const player = audio.createBufferSource();
      const gain = audio.createGain();
      const panner = pan && audio.createStereoPanner ? audio.createStereoPanner() : null;
      gain.gain.value = volume;
      player.buffer = buffer;
      player.connect(gain);
      if (panner) {
        panner.pan.value = pan;
        gain.connect(panner);
        panner.connect(audio.destination);
      } else {
        gain.connect(audio.destination);
      }
      const sources = active?.sources;
      sources?.add(player);
      player.addEventListener("ended", () => {
        sources?.delete(player);
        player.disconnect();
        gain.disconnect();
        panner?.disconnect();
      }, { once: true });
      player.start();
    }

    function stepSound(side, stride) {
      if (audio?.state !== "running") return;
      const left = side === "left";
      const index = (left ? 0 : 2) + stride % 2;
      if (!stepBuffers.has(index)) {
        const samples = globalThis.createGLStep(audio.sampleRate, index);
        const buffer = audio.createBuffer(1, samples.length, audio.sampleRate);
        buffer.getChannelData(0).set(samples);
        stepBuffers.set(index, buffer);
      }
      playBuffer(stepBuffers.get(index), (left ? .46 : .38) - (stride % 2) * .06, left ? -.48 : .48);
    }

    function sound(kind) {
      if (audio?.state !== "running") return;
      const shielded = kind === "shield" || kind === "break";
      const length = kind === "blast" ? .43 : kind === "break" ? .32 : kind === "fire" ? .11 : .18;
      const samples = Math.ceil(length * audio.sampleRate);
      const buffer = audio.createBuffer(1, samples, audio.sampleRate);
      const wave = buffer.getChannelData(0);
      for (let i = 0; i < samples; i++) {
        const time = i / audio.sampleRate;
        const tone = Math.sin(6.283 * time * (shielded ? 580 : kind === "blast" ? 57 : 120));
        const metal = shielded ? .32 * Math.sin(6.283 * time * 967) : 0;
        wave[i] = ((Math.random() * 1.5 - .75) * (shielded ? .56 : 1) + .25 * tone + metal) *
          Math.pow(1 - i / samples, shielded ? 2 : 3);
      }
      playBuffer(buffer, kind === "blast" ? .23 : .17);
    }

    function rect(x, y, w, h, color) {
      ctx.fillStyle = color;
      ctx.fillRect(x, y, w, h);
    }

    function text(value, x, y, size, color, align = "left") {
      ctx.font = `700 ${size}px "Segoe UI", "Yu Gothic", sans-serif`;
      ctx.textAlign = align;
      ctx.fillStyle = color;
      ctx.fillText(value, x, y);
    }

    function polygon(points, color) {
      ctx.fillStyle = color;
      ctx.beginPath();
      points.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
      ctx.closePath();
      ctx.fill();
    }

    function ellipse(x, y, rx, ry, color) {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    function drawUnit(unit, x, y, side, frame, rotation, fallen, time, pose) {
      const sprite = sprites[unit.id === "E" ? "ellie" : unit.side];
      ctx.save();
      ctx.translate(x, y - fallen * 42);
      ctx.scale(side, 1);
      ctx.rotate(rotation + fallen * 1.35);
      ctx.imageSmoothingEnabled = false;
      if (fallen > .4 && "filter" in ctx) ctx.filter = "brightness(.50) saturate(.60)";
      if (pose && available(rose[pose].image)) {
        const sheet = rose[pose];
        const left = sheet.cuts[frame], width = sheet.cuts[frame + 1] - left, scale = .45;
        ctx.drawImage(GLBattleBackground.litSprite(sheet.image, time), left, 0, width, 724, -width * scale / 2,
          -sheet.floor * scale, width * scale, 724 * scale);
      } else if (available(sprite)) {
        const base = frame < 3 ? 476 : 484;
        ctx.drawImage(GLBattleBackground.litSprite(sprite, time), frame % 3 * 512, Math.floor(frame / 3) * 512, 512, 512,
          -anchors[frame] * .64, -base * .64, 328, 328);
      } else {
        polygon([[-55, -18], [-44, -112], [-63, -177], [-35, -235], [41, -228],
          [65, -156], [50, -119], [69, -20], [35, -10], [0, -96], [-10, -10]], tint(unit));
        rect(-18, -246, 62, 27, tint(unit));
        rect(21, -191, 115, 24, "#22262a");
      }
      ctx.restore();
    }

    function header(unit, hp, right, shield = unit.shield) {
      const x = right ? 656 : 24;
      const align = right ? "right" : "left";
      const tx = right ? 936 : 24;
      const width = 280 * Math.max(0, hp) / unit.maxHp;
      text(unit.name + "  /  " + unit.frame, tx, 29, 20, tint(unit), align);
      rect(x, 43, 280, 8, "#504a42");
      rect(right ? x + 280 - width : x, 43, width, 8, tint(unit));
      text("HP " + hp + " / " + unit.maxHp, tx, 72, 16, "#f3e8db", align);
      if (unit.maxShield) {
        text(shield > 0 ? "盾 " + shield + " / " + unit.maxShield : "盾 破壊",
          right ? tx - 135 : tx + 135, 72, 15, "#9ad8ea", align);
      }
    }

    function impact(x, y, age, destroyed, shielded) {
      if (age < 0 || age > (destroyed ? 1.25 : .55)) return;
      const count = destroyed ? 45 : 19;
      if (destroyed) {
        const spread = clamp(age / .55);
        for (let i = 0; i < 12; i++) {
          const radius = 13 + 31 * seed(i + 64);
          const dx = (seed(i + 76) - .5) * 180 * spread;
          const dy = (seed(i + 91) - .5) * 122 * spread - age * 60;
          ctx.globalAlpha = (1 - clamp(age / .95)) * .82;
          ellipse(x + dx, y + dy, radius + age * 18, radius,
            i % 3 === 0 ? "#fff4bb" : i % 2 === 0 ? "#f79943" : "#b1502e");
        }
        ctx.globalAlpha = 1 - clamp(age / .55);
        ctx.strokeStyle = "#ffd19b";
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.ellipse(x, y, 15 + age * 240, 9 + age * 135, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
      const life = destroyed ? 1.2 : .53;
      if (shielded && age < .23) {
        ctx.globalAlpha = 1 - age / .23;
        ctx.strokeStyle = "#b7eaff";
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.ellipse(x, y, 10 + age * 93, 20 + age * 138, -.22, 0, Math.PI * 2);
        ctx.stroke();
      }
      for (let i = 0; i < count; i++) {
        const angle = seed(i + 211) * Math.PI * 2;
        const speed = 50 + seed(i + 432) * (destroyed ? 350 : 170);
        ctx.globalAlpha = 1 - clamp(age / life);
        rect(x + Math.cos(angle) * speed * age, y + Math.sin(angle) * speed * age + 150 * age * age,
          2 + seed(i + 12) * 9, 2 + seed(i + 12) * 3,
          shielded ? (i % 4 ? "#b2eaff" : "#e6f8ff") : (i % 4 ? "#ffbc64" : "#fff0ad"));
      }
      ctx.globalAlpha = 1;
    }

    function cutIn(t, duration) {
      const enter = 1 - Math.pow(1 - clamp(t / .20), 3);
      const exit = clamp((t - duration + .23) / .23);
      ctx.save();
      ctx.globalAlpha = enter * (1 - exit);
      rect(0, 82, W, 421, "#151019c9");
      ctx.translate(-650 * (1 - enter + exit), 0);
      polygon([[0, 98], [622, 98], [480, 484], [0, 484]], "#9a5265");
      ctx.beginPath();
      ctx.moveTo(0, 103);
      ctx.lineTo(609, 103);
      ctx.lineTo(468, 478);
      ctx.lineTo(0, 478);
      ctx.closePath();
      ctx.clip();
      rect(0, 102, 620, 380, "#5b3548");
      if (available(portrait)) {
        ctx.imageSmoothingEnabled = true;
        ctx.drawImage(portrait, -24, 89, 576, 432);
      }
      ctx.restore();
      ctx.save();
      ctx.globalAlpha = enter * (1 - exit);
      text("RAVEN CROW", 572, 193, 36, "#ffead7");
      rect(574, 211, 266, 2, "#c57c82");
      text("「アタシの出番だな。行くぞッ！」", 542, 285, 22, "#fff4e3");
      ctx.restore();
    }

    function gait(t, side) {
      if (t < WALK_FROM || t >= WALK_TO) return { frame: 0, weight: 0, contactAge: Infinity };
      const elapsed = t - CONTACT[side];
      const cycle = Math.floor(elapsed / STEP_INTERVAL);
      const contactAge = elapsed - cycle * STEP_INTERVAL;
      const frame = ((Math.floor(elapsed * 3 / STEP_INTERVAL) % 6) + 6) % 6;
      const weight = elapsed >= 0 ? 3 * Math.exp(-contactAge * 15) : 0;
      return { frame, weight, contactAge: elapsed >= 0 ? contactAge : Infinity };
    }

    function dust(x, floor, age, stride) {
      if (age >= .31) return;
      for (let i = 0; i < 8; i++) {
        const drift = (seed(i + stride) - .5) * 110 * age;
        const lift = seed(i + 64) * age * 35;
        ctx.globalAlpha = .4 * (1 - age / .31);
        rect(x + drift, floor - lift - 3, 3 + age * 18, 2 + age * 5, "#c6a478");
      }
      ctx.globalAlpha = 1;
    }

    function render(combat, shots, time, cutLength, environment) {
      const inCut = time >= CUT_FROM && time < CUT_FROM + cutLength;
      const t = inCut ? CUT_FROM : time >= CUT_FROM ? time - cutLength : time;
      const walk = clamp((t - WALK_FROM) / (WALK_TO - WALK_FROM));
      const approach = walk * walk * (3 - 2 * walk);
      let launched, landed;
      for (const shot of shots) {
        if (t >= shot.fireAt) launched = shot;
        if (t >= shot.impactAt && (shot.damage || shot.shieldDamage)) landed = shot;
      }
      const death = shots.find(shot => shot.lethal);
      const fallAge = death ? t - death.impactAt : -1;
      const fire = launched ? t - launched.fireAt : -1;
      const age = landed ? t - landed.impactAt : -1;
      const recoil = fire >= 0 ? 15 * Math.exp(-fire * 12) : 0;
      const hit = age >= 0 ? 26 * Math.exp(-age * 10) : 0;
      const fallen = clamp(fallAge * 3);
      const shake = motion.matches || age < 0 ? 0 : (landed.lethal ? 12 : 5) * Math.exp(-age * 7);
      const shield = landed ? landed.shield - landed.shieldDamage : combat.shieldBefore;
      rect(0, 0, W, H, "#665344");
      ctx.save();
      ctx.translate(Math.sin(t * 102) * shake, Math.cos(t * 124) * shake);
      ctx.imageSmoothingEnabled = false;
      const dynamic = GLBattleBackground.draw(ctx, { ...environment, seconds: time, cameraX: -44 + approach * 88 });
      if (!dynamic && available(background)) ctx.drawImage(background, 218 + approach * 34, 0, 1015, 512, -15, -11, 990, 562);
      const lighting = dynamic ? environment.time : "day";
      const left = 155 + approach * 62;
      const right = 806 - approach * 53;
      const floor = 439;
      const attackerGait = gait(t, "left");
      const defenderGait = gait(t, "right");
      let defenderFrame = defenderGait.frame, defenderPose;
      if (combat.defender.id === "E") {
        if (t < WALK_TO) defenderPose = "walk";
        else if (shield > 0) {
          defenderPose = "shield";
          defenderFrame = Math.min(5, Math.floor((t - WALK_TO) * 12));
        } else {
          defenderPose = "exposed";
          defenderFrame = age >= 0 && age < .6 ? (landed.breaksShield ? 2 : 3) : 0;
        }
      }
      ellipse(left, floor, 76, 11, "#2a241a55");
      ellipse(right, floor, 76, 11, "#2a241a55");
      drawUnit(combat.attacker, left - recoil, floor + (motion.matches ? 0 : attackerGait.weight),
        1, attackerGait.frame, -recoil * .004, 0, lighting);
      drawUnit(combat.defender, right + hit, floor + (motion.matches ? 0 : defenderGait.weight), -1,
        defenderFrame, hit * -.004, fallen, lighting, defenderPose);
      dust(left, floor, attackerGait.contactAge, 18);
      dust(right, floor, defenderGait.contactAge, 68);
      const muzzle = left + 145 - recoil;
      const y = floor - 184;
      if (fire >= 0 && fire < .11) {
        polygon([[muzzle, y], [muzzle + 16, y - 17], [muzzle + 25, y - 5],
          [muzzle + 78, y], [muzzle + 21, y + 9], [muzzle + 12, y + 15]], "#ffb44c");
        polygon([[muzzle, y], [muzzle + 20, y - 6], [muzzle + 54, y], [muzzle + 17, y + 5]], "#fff2ba");
      }
      if (fire >= 0 && fire <= FLIGHT) {
        const trace = muzzle + clamp(fire / FLIGHT) * (right - 27 - muzzle);
        rect(trace - 49, y - 1, 49, 3, "#fff0a4");
        rect(muzzle - 68 - fire * 82, y - fire * 105 + 245 * fire * fire, 6, 4, "#d3a05a");
      }
      if (landed) impact(right - (landed.shieldDamage ? 51 : 27), y, age, landed.lethal, landed.shieldDamage > 0);
      if (fallAge > .2) {
        for (let i = 0; i < 9; i++) {
          const f = (fallAge * .63 + i / 9) % 1;
          ctx.globalAlpha = (1 - f) * clamp(fallAge * 2) * .48;
          ellipse(right + f * 50 + (seed(i + 4) - .5) * 30, floor - 70 - f * 175, 14 + f * 21, 11 + f * 19, "#393431");
        }
        ctx.globalAlpha = 1;
      }
      ctx.restore();
      for (const shot of shots) {
        const spread = (shot.index - (shots.length - 1) / 2) * 65;
        const shieldOffset = shot.damage && shot.shieldDamage ? 20 : 0;
        const progress = (t - shot.impactAt) / .86;
        const popupY = floor - 296 + (shot.index % 2) * 17;
        drawGLDamage(ctx, { amount: shot.damage, shield: false, x: right + spread + shieldOffset,
          y: popupY, size: 35, ascent: 26, progress });
        drawGLDamage(ctx, { amount: shot.shieldDamage, shield: true, x: right + spread - shieldOffset,
          y: popupY, size: 35, ascent: 26, progress });
      }
      rect(0, 0, W, 85, "#1b1d1be8");
      rect(0, 83, W, 2, "#92775a");
      header(combat.attacker, combat.attacker.hp, false);
      const hp = landed ? landed.hp - Math.round(landed.damage * clamp(age / .18)) : combat.before;
      header(combat.defender, hp, true, shield);
      text("PROJECT-GL", 480, 36, 22, "#eddbbf", "center");
      text("MISSION 01  /  WASTELAND", 480, 63, 13, "#ccb296", "center");
      rect(0, 500, W, 40, "#1b1d1bef");
      const status = t < WALK_TO ? "接近中" : !launched ? "射撃態勢" : !landed ? "射撃" :
        landed.lethal ? "目標撃破" : landed.breaksShield ? "シールド破壊" :
        landed.shieldDamage ? "シールドで受け止めた" : "命中  /  " + combat.damage + " ダメージ";
      text(status,
        22, 526, 18, "#fae3bf");
      if (shots.length > 1 && launched) text("3点バースト  " + (launched.index + 1) + " / " + shots.length,
        938, 526, 17, "#fae3bf", "right");
      if (inCut) cutIn(time - CUT_FROM, cutLength);
    }

    function stop() {
      if (!active) return;
      const { raf, resolve, sources } = active;
      active = null;
      cancelAnimationFrame(raf);
      for (const source of sources) source.stop();
      if (dialog.open) dialog.close();
      resolve();
    }

    function play(combat, withSound, environment = {}) {
      if (active) stop();
      const cutLength = combat.attacker.id === "R" && !motion.matches ? 1.34 : 0;
      const shots = battleShots(combat);
      const duration = cutLength + (shots.length - 1) * BURST_INTERVAL + (combat.after === 0 ? 6.05 : 5.10);
      const events = [];
      for (const [side, start] of Object.entries(CONTACT)) {
        for (let stride = 0; start + stride * STEP_INTERVAL < WALK_TO; stride++) {
          events.push({ at: start + stride * STEP_INTERVAL, play: () => stepSound(side, stride) });
        }
      }
      for (const shot of shots) {
        events.push({ at: shot.fireAt + cutLength, play: () => sound("fire") });
        if (!shot.damage && !shot.shieldDamage) continue;
        const kind = shot.lethal ? "blast" : shot.breaksShield ? "break" : shot.shieldDamage ? "shield" : "hit";
        events.push({ at: shot.impactAt + cutLength, play: () => sound(kind) });
      }
      events.sort((a, b) => a.at - b.at);
      const report = combat.shieldDamage ? "盾 " + combat.shieldDamage + " ダメージ" +
        (combat.shieldAfter === 0 ? "・破壊" : "") + (combat.damage ? " / 本体 " + combat.damage + " ダメージ" : "") :
        combat.damage + " ダメージ";
      caption.textContent = `${combat.attacker.name} → ${combat.defender.name}　${report}`;
      render(combat, shots, 0, cutLength, environment);
      dialog.showModal();
      return new Promise(resolve => {
        const started = performance.now();
        const playback = { raf: 0, resolve, sources: new Set() };
        active = playback;
        let nextEvent = 0;
        function frame(now) {
          if (active !== playback) return;
          const time = (now - started) / 1000;
          if (time >= duration) return stop();
          while (events[nextEvent] && time >= events[nextEvent].at) {
            if (withSound && time - events[nextEvent].at < .16) events[nextEvent].play();
            nextEvent++;
          }
          render(combat, shots, time, cutLength, environment);
          playback.raf = requestAnimationFrame(frame);
        }
        playback.raf = requestAnimationFrame(frame);
      });
    }

    dialog.addEventListener("cancel", event => { event.preventDefault(); stop(); });
    document.addEventListener("visibilitychange", () => { if (document.hidden) stop(); });
    return { play, stop, enableSound };
  }

  globalThis.createGLBattle = createBattle;
}());
