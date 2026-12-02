(function () {
  "use strict";

  const get = id => document.getElementById(id);
  const canvas = get("scene"), ctx = canvas.getContext("2d", { alpha: false });
  const renderer = GLBattleBackground;
  const cells = [...get("neighbor-map").querySelectorAll("button")];
  const neighbors = {};
  const settings = {};
  const defaults = renderer.atmosphereDefaults;
  const atmosphere = { ...defaults, hazeColors: { ...defaults.hazeColors } };
  const percentageKeys = new Set(["saturation", "contrast", "hazeAmount", "scale"]);
  const atmosphereKeys = ["saturation", "contrast", "hazeAmount", "blur", "scale", "offsetX", "offsetY", "parallax"];
  const atmosphereInputs = Object.fromEntries(atmosphereKeys.map(key => [key, get("atmosphere-" + key)]));
  const atmosphereOutputs = Object.fromEntries(atmosphereKeys.map(key =>
    [key, document.querySelector(`output[for="${atmosphereInputs[key].id}"]`)]));
  const hazePicker = get("atmosphere-color"), enabled = get("atmosphere-enabled");
  const json = get("atmosphere-json"), exportDetails = get("atmosphere-export");
  const assets = ["abf-ally.png", "abf-enemy.png"].map(file => {
    const image = new Image();
    image.src = "assets/" + file;
    return image;
  });
  let failures = 0, cloudOffset = 0, last = null, count = 0, start = null;
  const camera = get("camera");
  camera.min = -renderer.CAMERA_LIMIT;
  camera.max = renderer.CAMERA_LIMIT;
  settings.atmosphere = atmosphere;

  function refreshExport() {
    json.value = JSON.stringify(atmosphere, null, 2);
    get("atmosphere-copy-status").textContent = "";
  }

  function refreshAtmosphere() {
    hazePicker.value = atmosphere.hazeColors[settings.time || "day"];
    for (const key of atmosphereKeys) {
      const value = atmosphere[key];
      const output = atmosphereOutputs[key];
      if (percentageKeys.has(key)) output.textContent = Math.round(value * 100) + "%";
      else if (key === "parallax") output.textContent = value.toFixed(2);
      else output.textContent = value + " px";
    }
    const placement = renderer.ridgePlacement(atmosphere);
    const limits = [];
    if (Math.abs(placement.scale - atmosphere.scale) > .002) limits.push("拡大率 " + (placement.scale * 100).toFixed(1) + "%");
    if (placement.offsetX !== atmosphere.offsetX) limits.push("X " + placement.offsetX + " px");
    if (placement.offsetY !== atmosphere.offsetY) limits.push("Y " + placement.offsetY + " px");
    const note = get("atmosphere-note");
    note.hidden = !limits.length;
    note.textContent = limits.length ? "画像端を隠すため補正中  " + limits.join(" / ") : "";
    if (exportDetails.open) refreshExport();
  }

  function resetAtmosphere() {
    Object.assign(atmosphere, defaults, { hazeColors: { ...defaults.hazeColors } });
    enabled.checked = atmosphere.enabled;
    for (const key of atmosphereKeys) atmosphereInputs[key].value = atmosphere[key] * (percentageKeys.has(key) ? 100 : 1);
    refreshAtmosphere();
  }

  function update() {
    for (const cell of cells) neighbors[cell.dataset.dir] = cell.getAttribute("aria-pressed") === "true" ? "ridge" : "plain";
    const surroundings = Object.values(neighbors).includes("ridge");
    get("surroundings").value = surroundings ? "ridge" : "clear";
    settings.time = get("time").value;
    hazePicker.value = atmosphere.hazeColors[settings.time];
    settings.terrain = get("terrain").value;
    settings.neighbors = neighbors;
    settings.cameraX = Number(camera.value);
    for (const key of ["clouds", "orb", "stars", "ridge", "parallax", "tint"]) settings[key] = get(key).checked;
    get("center-tile").textContent = get("terrain").selectedOptions[0].textContent;
    const status = [get("time").selectedOptions[0].textContent, get("center-tile").textContent,
      surroundings && settings.ridge ? "周辺岩山あり" : "周辺岩山なし"];
    if (failures) status.push("一部の背景素材を読み込めません");
    get("scene-status").textContent = status.join(" / ");
  }

  for (const cell of cells) {
    cell.addEventListener("click", () => {
      cell.setAttribute("aria-pressed", String(cell.getAttribute("aria-pressed") !== "true"));
      update();
    });
  }
  get("surroundings").addEventListener("change", event => {
    for (const cell of cells) cell.setAttribute("aria-pressed", String(event.target.value === "ridge" && cell.dataset.dir === "N"));
    update();
  });
  document.querySelector(".viewer-controls").addEventListener("input", event => {
    if (event.target.id !== "surroundings" && !event.target.id.startsWith("atmosphere-")) update();
  });
  document.querySelector(".viewer-controls").addEventListener("submit", event => event.preventDefault());
  get("ridge-atmosphere").addEventListener("input", event => {
    const input = event.target;
    if (input === enabled) atmosphere.enabled = input.checked;
    else if (input === hazePicker) atmosphere.hazeColors[settings.time || "day"] = input.value;
    else {
      const key = atmosphereKeys.find(name => atmosphereInputs[name] === input);
      if (!key) return;
      atmosphere[key] = Number(input.value) / (percentageKeys.has(key) ? 100 : 1);
    }
    refreshAtmosphere();
  });
  get("atmosphere-reset").addEventListener("click", resetAtmosphere);
  exportDetails.addEventListener("toggle", () => { if (exportDetails.open) refreshExport(); });
  get("atmosphere-copy").addEventListener("click", async () => {
    refreshExport();
    try {
      await navigator.clipboard.writeText(json.value);
      get("atmosphere-copy-status").textContent = "コピーしました";
    } catch {
      json.select();
      get("atmosphere-copy-status").textContent = "選択したJSONをコピーできます";
    }
  });
  document.addEventListener("visibilitychange", () => {
    last = null;
    start = null;
    count = 0;
  });

  function unit(image, x, facing) {
    if (!image.complete || image.naturalWidth === 0) return;
    ctx.save();
    ctx.translate(x, 442);
    ctx.fillStyle = "#16121566";
    ctx.beginPath();
    ctx.ellipse(0, 0, 69, 9, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.scale(facing, 1);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(renderer.litSprite(image, settings.time, settings.tint), 0, 0, 512, 512, -138, -305, 328, 328);
    ctx.restore();
  }

  function frame(now) {
    if (last !== null) cloudOffset += (now - last) / 1000 * Number(get("cloud-speed").value);
    last = now;
    if (start === null) start = now;
    count++;
    if (now - start >= 550) {
      get("fps").textContent = Math.round(count * 1000 / (now - start)) + " fps";
      start = now;
      count = 0;
    }
    if (renderer.draw(ctx, { ...settings, seconds: cloudOffset, cloudSpeed: 1 }) && get("unit").checked) {
      unit(assets[0], 225, 1);
      unit(assets[1], 735, -1);
    }
    requestAnimationFrame(frame);
  }

  renderer.ready.then(results => {
    failures = results.filter(result => result.status === "rejected").length;
    update();
    resetAtmosphere();
    requestAnimationFrame(frame);
  });
}());
