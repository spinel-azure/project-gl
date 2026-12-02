(function () {
  "use strict";

  const WIDTH = 960, HEIGHT = 540, PAD = 14;
  const SPAN = WIDTH + 2 * PAD, LAYER_HEIGHT = HEIGHT + 2 * PAD;
  const RIDGE_HEIGHT = 400, RIDGE_FLOOR = 524;
  const RIDGE_MIN_FLOOR = 384;
  const CAMERA_LIMIT = 320;
  const directory = "images/backgrounds/avif/";
  const files = { plain: "bg_wasteland.avif", rock: "bg_rocky_terrain.avif",
    ridge: "bg_rocky_mountain.avif", clouds: "bg_clouds.avif" };
  const TIMES = {
    dawn: { sky: ["#454d87", "#b58daa", "#ffd4ad"], orb: [208, 309, 27, "#ffe3bb"],
      cloud: "rgba(214,146,174,.28)", land: "rgba(181,105,126,.22)", unit: "rgba(204,140,151,.19)" },
    day: { sky: ["#0050cc", "#3298ef", "#a8def8"], orb: [745, 112, 29, "#fff3c6"] },
    dusk: { sky: ["#352b70", "#e87846", "#ffcf75"], orb: [745, 285, 34, "#ffdf8c"],
      cloud: "rgba(205,105,122,.34)", land: "rgba(178,71,48,.33)", unit: "rgba(189,82,51,.24)" },
    night: { sky: ["#05091c", "#101d3e", "#263b60"], orb: [707, 102, 22, "#d9e7fd"],
      cloud: "rgba(29,44,79,.74)", land: "rgba(14,24,52,.74)", unit: "rgba(25,42,76,.48)" }
  };
  const originals = new Map(), graded = new Map(), skies = new Map(), spriteCache = new WeakMap();
  const ridgeGrades = new Map();
  const atmosphereDefaults = Object.freeze({
    enabled: true, saturation: .65, contrast: .75, hazeAmount: .35,
    hazeColors: Object.freeze({ dawn: "#9694b8", day: "#91aed5", dusk: "#c59196", night: "#293b60" }),
    blur: 0, scale: 1, offsetX: 0, offsetY: 0, parallax: .15
  });
  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
  const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
  const modulo = (value, period) => ((value % period) + period) % period;

  function surface(width, height) {
    if (typeof OffscreenCanvas === "function") return new OffscreenCanvas(width, height);
    const result = document.createElement("canvas");
    result.width = width;
    result.height = height;
    return result;
  }

  function normalize(img, key) {
    const height = key === "ridge" ? RIDGE_HEIGHT : LAYER_HEIGHT;
    const layer = surface(Math.round(img.naturalWidth * height / img.naturalHeight), height);
    const ctx = layer.getContext("2d");
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(img, 0, 0, layer.width, layer.height);
    if (key === "clouds") {
      const fade = 44 / layer.width;
      const ends = ctx.createLinearGradient(0, 0, layer.width, 0);
      ends.addColorStop(0, "transparent");
      ends.addColorStop(fade, "#fff");
      ends.addColorStop(1 - fade, "#fff");
      ends.addColorStop(1, "transparent");
      ctx.globalCompositeOperation = "destination-in";
      ctx.fillStyle = ends;
      ctx.fillRect(0, 0, layer.width, layer.height);
    }
    originals.set(key, layer);
  }

  const ready = Promise.allSettled(Object.entries(files).map(([key, filename]) => new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      try { normalize(img, key); resolve(); } catch (error) { reject(error); }
    };
    img.onerror = () => reject(new Error(filename + " の読み込みに失敗しました。"));
    img.src = directory + filename;
  })));

  function colorize(source, color) {
    const result = surface(source.width, source.height);
    const brush = result.getContext("2d");
    brush.imageSmoothingEnabled = false;
    brush.drawImage(source, 0, 0);
    brush.globalCompositeOperation = "source-atop";
    brush.fillStyle = color;
    brush.fillRect(0, 0, result.width, result.height);
    return result;
  }

  function layerFor(key, time, tint) {
    const source = originals.get(key);
    const palette = TIMES[time];
    const color = key === "clouds" ? palette.cloud : palette.land;
    if (!source || !tint || !color) return source;
    const cacheKey = key + "/" + time;
    const existing = graded.get(cacheKey);
    const result = existing || colorize(source, color);
    if (existing) graded.delete(cacheKey);
    graded.set(cacheKey, result);
    if (graded.size > 6) graded.delete(graded.keys().next().value);
    return result;
  }

  function adjustRidgeColors(source, time, settings) {
    const result = surface(source.width, source.height);
    const ctx = result.getContext("2d");
    const { saturation, contrast } = settings;
    const nightBrightness = time === "night" ? 1 - Math.max(0, 1 - contrast) * .38 : 1;
    if ("filter" in ctx) {
      ctx.filter = `saturate(${saturation}) contrast(${contrast}) brightness(${nightBrightness})`;
      ctx.drawImage(source, 0, 0);
      ctx.filter = "none";
    } else {
      ctx.drawImage(source, 0, 0);
      try {
        const pixels = ctx.getImageData(0, 0, result.width, result.height);
        const data = pixels.data;
        for (let i = 0; i < data.length; i += 4) {
          if (!data[i + 3]) continue;
          const luma = .2126 * data[i] + .7152 * data[i + 1] + .0722 * data[i + 2];
          for (let c = 0; c < 3; c++) {
            const channel = clamp(luma + (data[i + c] - luma) * saturation, 0, 255);
            data[i + c] = clamp(128 + (channel - 128) * contrast, 0, 255) * nightBrightness;
          }
        }
        ctx.putImageData(pixels, 0, 0);
      } catch (error) {
        // Local-file canvases can forbid pixel reads. The atmosphere tint still works there.
        if (error.name !== "SecurityError") throw error;
      }
    }
    ctx.globalCompositeOperation = "source-atop";
    ctx.globalAlpha = settings.hazeAmount;
    ctx.fillStyle = settings.hazeColors[time];
    ctx.fillRect(0, 0, result.width, result.height);
    ctx.globalAlpha = 1;
    return result;
  }

  function blurRidge(result, blur) {
    const ctx = result.getContext("2d");
    if ("filter" in ctx) {
      const pad = Math.ceil(blur * 3);
      const softened = surface(result.width + 2 * pad, result.height + 2 * pad);
      const brush = softened.getContext("2d");
      brush.filter = `blur(${blur}px)`;
      brush.drawImage(result, pad, pad);
      ctx.drawImage(softened, -pad, -pad);
      return;
    }
    const divisor = 1 + blur;
    const reduced = surface(Math.ceil(result.width / divisor), Math.ceil(result.height / divisor));
    const brush = reduced.getContext("2d");
    brush.imageSmoothingEnabled = true;
    brush.drawImage(result, 0, 0, reduced.width, reduced.height);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(reduced, 0, 0, result.width, result.height);
  }

  function ridgeFor(time, tint, settings) {
    const base = layerFor("ridge", time, tint);
    if (!base || !settings.enabled) return base;
    const { saturation, contrast, hazeAmount, hazeColors, blur } = settings;
    const key = [time, tint, saturation, contrast, hazeAmount, hazeColors[time], blur].join("/");
    if (ridgeGrades.has(key)) return ridgeGrades.get(key);
    const result = adjustRidgeColors(base, time, settings);
    if (blur > 0) blurRidge(result, blur);
    ridgeGrades.set(key, result);
    if (ridgeGrades.size > 4) ridgeGrades.delete(ridgeGrades.keys().next().value);
    return result;
  }

  function ridgePlacement(settings, layer = originals.get("ridge")) {
    const sourceWidth = layer?.width ?? RIDGE_HEIGHT * 3;
    const sourceHeight = layer?.height ?? RIDGE_HEIGHT;
    const width = Math.max(SPAN, Math.round(sourceWidth * settings.scale));
    const height = Math.round(sourceHeight * width / sourceWidth);
    const room = Math.floor((width - SPAN) / 2);
    return {
      width, height, scale: width / sourceWidth,
      offsetX: clamp(settings.offsetX, -room, room),
      offsetY: Math.max(RIDGE_MIN_FLOOR - RIDGE_FLOOR, settings.offsetY)
    };
  }

  function drawRidge(ctx, layer, camera, settings) {
    const { width, height, offsetX, offsetY } = ridgePlacement(settings, layer);
    const travel = width - SPAN;
    const left = -PAD - clamp(Math.round(travel / 2 + camera - offsetX), 0, travel);
    ctx.drawImage(layer, left, RIDGE_FLOOR + offsetY - height, width, height);
  }

  function litSprite(source, time, tint = true) {
    const color = TIMES[time]?.unit;
    if (!color || !tint) return source;
    const cached = spriteCache.get(source);
    if (cached?.time === time) return cached.image;
    const image = colorize(source, color);
    spriteCache.set(source, { time, image });
    return image;
  }

  function skyFor(time) {
    if (skies.has(time)) return skies.get(time);
    const colors = TIMES[time].sky.map(rgb);
    const result = surface(1, LAYER_HEIGHT);
    const ctx = result.getContext("2d");
    for (let i = 0; i < 28; i++) {
      const z = i / 27 * 2;
      const left = z < 1 ? 0 : 1, blend = z - left;
      const channels = colors[left].map((a, c) => Math.round(a + (colors[left + 1][c] - a) * blend));
      const start = Math.floor(LAYER_HEIGHT * i / 28);
      ctx.fillStyle = "rgb(" + channels.join(",") + ")";
      ctx.fillRect(0, start, 1, Math.floor(LAYER_HEIGHT * (i + 1) / 28) - start);
    }
    skies.set(time, result);
    return result;
  }

  let seed = 178321;
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  const starColors = ["#fbefdc", "#e0ecff", "#a5b9e0"];
  const stars = Array.from({ length: 104 }, () => ({
    x: Math.floor(random() * SPAN) - PAD, y: Math.floor(random() * 360) - PAD,
    size: random() > .93 ? 3 : random() > .65 ? 2 : 1,
    alpha: .36 + random() * .61, color: starColors[Math.floor(random() * starColors.length)]
  }));

  function drawSkyObjects(ctx, time, showOrb, showStars) {
    if (time === "night" && showStars) {
      for (const star of stars) {
        ctx.globalAlpha = star.alpha;
        ctx.fillStyle = star.color;
        ctx.fillRect(star.x, star.y, star.size, star.size);
      }
      ctx.globalAlpha = 1;
    }
    if (!showOrb) return;
    const [x, y, r, color] = TIMES[time].orb;
    ctx.fillStyle = color;
    for (let row = -r; row <= r; row += 2) {
      const halfWidth = Math.floor(Math.sqrt(r * r - row * row));
      if (halfWidth) ctx.fillRect(x - halfWidth, y + row, 2 * halfWidth + 1, 2);
    }
    if (time === "night") {
      ctx.fillStyle = "#aebddb";
      ctx.fillRect(x - 8, y - 6, 13, 5);
      ctx.fillRect(x + 4, y + 5, 10, 4);
    }
  }

  function landscape(ctx, layer, camera, top = -PAD) {
    const span = Math.min(SPAN, layer.width);
    const edge = Math.max(0, layer.width - span);
    const start = clamp(Math.round(edge / 2 + camera), 0, edge);
    ctx.drawImage(layer, start, 0, span, layer.height, -PAD, top, SPAN, layer.height);
  }

  function cloudLayer(ctx, layer, camera, seconds, speed) {
    // The faded 44-pixel ends overlap across the loop.
    const period = layer.width - 44;
    const shift = modulo(Math.round(layer.width * .34 + camera - seconds * speed), period);
    for (let left = -PAD - shift - period; left < WIDTH + PAD; left += period) {
      if (left + layer.width > -PAD) ctx.drawImage(layer, left, -PAD);
    }
  }

  function draw(ctx, options = {}) {
    const {
      terrain = "plain", neighbors = {}, seconds = 0, cameraX = 0, cloudSpeed = 3,
      clouds = true, orb = true, stars = true, ridge = true, parallax = true, tint = true,
      atmosphere = atmosphereDefaults
    } = options;
    const time = Object.hasOwn(TIMES, options.time) ? options.time : "day";
    const foreground = layerFor(terrain === "rock" ? "rock" : "plain", time, tint);
    if (!foreground) return false;
    const camera = clamp(cameraX, -CAMERA_LIMIT, CAMERA_LIMIT);
    const nearRidge = ridge && Object.values(neighbors).includes("ridge");
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(skyFor(time), -PAD, -PAD, SPAN, LAYER_HEIGHT);
    drawSkyObjects(ctx, time, orb, stars);
    const cloudsImage = clouds && layerFor("clouds", time, tint);
    if (cloudsImage) cloudLayer(ctx, cloudsImage, camera * (parallax ? .05 : 1), seconds, cloudSpeed);
    const distant = nearRidge && ridgeFor(time, tint, atmosphere);
    if (distant) drawRidge(ctx, distant, camera * (parallax ? atmosphere.parallax : 1), atmosphere);
    landscape(ctx, foreground, camera);
    ctx.restore();
    return true;
  }

  globalThis.GLBattleBackground = { draw, litSprite, ready, CAMERA_LIMIT, atmosphereDefaults, ridgePlacement };
}());
