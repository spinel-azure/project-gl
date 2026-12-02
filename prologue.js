(function () {
  "use strict";

  const timing = Object.freeze({
    fadeIn: 2, scrollDelay: 3, linger: 2, fadeOut: 2, skipFade: .45,
    rotation: 120, typeSize: .04, lineHeight: 1.6, scrollSpeed: .05
  });
  const visual = Object.freeze({
    planetModel: "models/ainearth.glb",
    planetTexture: "images/ui/ainearth_surface_texture.avif",
    preview: "images/ui/ainearth_preview.png",
    diameter: .8, brightness: .63, stars: 190
  });
  const text = `ここは地球から遥か、遥か遠く離れた惑星アイネイアース。

遠い昔、深刻な環境汚染と資源の枯渇、そして度重なる戦争によって荒廃した地球を脱出した人々が、

幾世代にもわたる長い、長い放浪の末にたどり着いた新天地だ。

しかし、現在この惑星に暮らす人々から《地球》の記憶が失われて久しい――。

惑星アイネイアースには、東西ふたつの大陸が存在する。

東の大陸《オストランド》。

温暖な気候と豊かな自然に恵まれ、人々が文明を築き上げてきた大地。

そして、西の大陸《ヴェストランド》。

そこは、まるで人間の侵入を拒むかのような、過酷な自然が支配する荒野であった。

だが、その大地の奥深くには、莫大な富が眠っていた。

希少金属《ゼルテネ・メタレ》。

希少土類《ゼルテネ・エルデン》。

文明の発展に欠かせないこれらの資源を求め、一攫千金を夢見る者たちが、次々と西の大陸へ渡っていった。

開拓者、鉱夫、商人、そして無法者たち。

富のあるところには争いが生まれ、争いのあるところには、銃を手にする者たちが集まる。

やがて人々は、西の荒野を渡り歩き、銃と鋼鉄の巨人を武器に生きる彼らを、こう呼ぶようになった。

《ヴェスト・ゼルトナー（Westsöldner）》

――西部傭兵、と。

そして、この物語もまた、一人の傭兵から始まる。

その名は、レイヴン・クロウ。

黒鴉傭兵団を率いる、一人の女である。`;

  const font = '"DotGothic16", "Yu Gothic UI", sans-serif';
  const paragraphs = text.split("\n\n");
  const cannotStart = /^[、。）」》ー――]/u;
  const cannotEnd = /[（「《]$/u;
  const clamp = value => Math.min(1, Math.max(0, value));
  function createStars() {
    let seed = 6843;
    const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
    return Array.from({ length: visual.stars }, () => [random(), random(), random()]);
  }

  function layoutText(context, maxWidth, lineHeight) {
    const lines = [];
    let offset = 0;
    for (const paragraph of paragraphs) {
      let line = "";
      for (const token of paragraph.match(/[A-Za-zÀ-ÿ]+|./gu)) {
        if (line && context.measureText(line + token).width > maxWidth && !cannotStart.test(token)) {
          let opening = "";
          if (cannotEnd.test(line) && line.length > 1) {
            opening = line.slice(-1);
            line = line.slice(0, -1);
          }
          lines.push({ line, offset });
          offset += lineHeight;
          line = opening;
        }
        line += token;
      }
      lines.push({ line, offset });
      offset += lineHeight * 1.55;
    }
    return lines;
  }

  globalThis.createGLPrologue = function (root, { fadeAudio, pauseAudio, resumeAudio }) {
    const stage = root.querySelector(".prologue-stage");
    const space = root.querySelector(".prologue-space");
    const planet = root.querySelector(".prologue-planet");
    const words = root.querySelector(".prologue-words");
    const shade = root.querySelector(".prologue-shade");
    const skip = root.querySelector("button");
    root.querySelector(".prologue-transcript").textContent = text;
    const background = space.getContext("2d", { alpha: false });
    const foreground = words.getContext("2d");
    const stars = createStars();
    let running;

    function play() {
      if (running) return running;
      running = new Promise(resolve => {
        const abort = new AbortController();
        const signal = abort.signal;
        let renderer, preview;
        let frame = 0, elapsed = 0, previous = null, fadeStarted = null, fadeLength = 0, fadeFrom = 0;
        let width, height, lines, lineHeight;

        function drawSpace() {
          background.fillStyle = "#020306";
          background.fillRect(0, 0, width, height);
          for (const [x, y, tone] of stars) {
            background.fillStyle = tone > .93 ? "#e0efff" : tone > .55 ? "#7893ad" : "#35485e";
            const size = tone > .96 ? 2 : 1;
            background.fillRect(Math.floor(x * width), Math.floor(y * height), size, size);
          }
          if (!preview || renderer) return;
          const radius = height * visual.diameter / 2;
          background.save();
          background.beginPath();
          background.arc(width / 2, height / 2, radius, 0, 2 * Math.PI);
          background.clip();
          background.globalAlpha = visual.brightness;
          background.drawImage(preview, 462, 140, 336, 336, width / 2 - radius, height / 2 - radius, radius * 2, radius * 2);
          background.restore();
        }

        function resize() {
          const bounds = stage.getBoundingClientRect();
          // Draw at up to 960×540 and let CSS scale the pixel art on larger displays.
          width = Math.min(960, Math.max(1, Math.round(bounds.width)));
          height = Math.round(width * 9 / 16);
          for (const canvas of [space, planet, words]) {
            canvas.width = width;
            canvas.height = height;
          }
          background.imageSmoothingEnabled = foreground.imageSmoothingEnabled = false;
          const size = Math.max(14, Math.round(height * timing.typeSize));
          lineHeight = size * timing.lineHeight;
          foreground.font = `${size}px ${font}`;
          foreground.textAlign = "center";
          foreground.textBaseline = "top";
          foreground.strokeStyle = "#000";
          foreground.lineWidth = Math.max(2, size / 6);
          foreground.lineJoin = "round";
          foreground.fillStyle = "#fff";
          lines = layoutText(foreground, width * .83, lineHeight);
          drawSpace();
        }

        function showFallback() {
          if (signal.aborted) return;
          renderer?.dispose();
          renderer = null;
          stage.dataset.planet = preview ? "static" : "none";
          if (preview) return;
          const image = new Image();
          image.src = visual.preview;
          image.decode().then(() => {
            if (signal.aborted) return;
            preview = image;
            stage.dataset.planet = "static";
            drawSpace();
          }).catch(() => {});
        }

        function fade(length) {
          if (fadeStarted !== null) return;
          fadeStarted = elapsed;
          fadeLength = length;
          fadeFrom = 1 - clamp(elapsed / timing.fadeIn);
          skip.disabled = true;
          fadeAudio(length);
        }

        function finish() {
          abort.abort();
          cancelAnimationFrame(frame);
          renderer?.dispose();
          space.width = space.height = words.width = words.height = 1;
          root.hidden = true;
          running = null;
          resolve();
        }

        function draw(now) {
          if (previous !== null) elapsed += (now - previous) / 1000;
          previous = now;
          const angle = (elapsed % timing.rotation) * (2 * Math.PI / timing.rotation);
          renderer?.draw(angle, visual.diameter);

          foreground.clearRect(0, 0, width, height);
          if (elapsed >= timing.scrollDelay) {
            const y = height - (elapsed - timing.scrollDelay) * timing.scrollSpeed * height;
            for (const row of lines) {
              const top = y + row.offset;
              if (top >= height || top < -lineHeight) continue;
              foreground.strokeText(row.line, width / 2, Math.round(top));
              foreground.fillText(row.line, width / 2, Math.round(top));
            }
            if (y + lines.at(-1).offset + lineHeight + timing.linger * timing.scrollSpeed * height < 0) {
              fade(timing.fadeOut);
            }
          }
          const opacity = fadeStarted === null ? 1 - clamp(elapsed / timing.fadeIn)
            : fadeFrom + (1 - fadeFrom) * clamp((elapsed - fadeStarted) / fadeLength);
          shade.style.opacity = opacity;
          if (fadeStarted !== null && opacity >= 1 && elapsed - fadeStarted >= fadeLength) finish();
          else frame = requestAnimationFrame(draw);
        }

        root.hidden = false;
        stage.dataset.planet = "loading";
        shade.style.opacity = 1;
        skip.disabled = false;
        resize();
        skip.focus({ preventScroll: true });
        window.addEventListener("resize", resize, { signal });
        skip.addEventListener("click", () => fade(timing.skipFade), { signal });
        document.addEventListener("keydown", event => {
          if (event.key !== "Escape") return;
          event.preventDefault();
          event.stopPropagation();
          fade(timing.skipFade);
        }, { signal, capture: true });
        document.addEventListener("visibilitychange", () => {
          previous = null;
          cancelAnimationFrame(frame);
          if (document.hidden) pauseAudio();
          else {
            resumeAudio();
            frame = requestAnimationFrame(draw);
          }
        }, { signal });
        planet.addEventListener("webglcontextlost", event => {
          event.preventDefault();
          showFallback();
        }, { signal });
        document.fonts?.load(`22px ${font}`, text).then(() => {
          if (!signal.aborted) resize();
        }).catch(() => {});
        if (location.protocol === "file:") showFallback();
        else createGLAinearth(planet, visual, signal).then(value => {
          if (signal.aborted) value.dispose();
          else {
            renderer = value;
            stage.dataset.planet = "webgl";
          }
        }).catch(showFallback);
        if (!document.hidden) frame = requestAnimationFrame(draw);
      });
      return running;
    }
    return { play };
  };
}());
