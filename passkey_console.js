(function () {
  "use strict";

  const ACCESS_CODE = "20261129";
  const STORAGE_KEY = "project_gl_auth_failures";
  const VERIFIED_KEY = "project_gl_auth_verified";
  const DIGITS = 8;
  const LIMIT = 3;
  const RESULT_TIME = 1500;
  const FADE_TIME = 320;
  const isDigit = key => /^[0-9]$/.test(key);

  function createPasskeyState(accessCode, storage) {
    let failures = 0;
    let input = "";
    let phase = "entry";
    let verified = false;

    function isVerified() {
      try {
        if (storage) verified = storage.getItem(VERIFIED_KEY) === "true";
      } catch {
        storage = null;
      }
      return verified;
    }

    function readFailures() {
      try {
        if (storage) {
          const value = Number(storage.getItem(STORAGE_KEY));
          failures = Number.isInteger(value) && value > 0 ? Math.min(LIMIT, value) : 0;
        }
      } catch {
        storage = null;
      }
    }

    function saveFailures(count) {
      failures = count;
      try {
        if (count === 0) storage?.removeItem(STORAGE_KEY);
        else storage?.setItem(STORAGE_KEY, String(count));
      } catch {
        storage = null;
      }
    }

    function open() {
      readFailures();
      input = "";
      phase = failures >= LIMIT ? "blocked" : "entry";
    }

    function press(key) {
      if (phase !== "entry") return false;
      if (isDigit(key) && input.length < DIGITS) input += key;
      else if (key === "backspace" && input) input = input.slice(0, -1);
      else if (key === "clear" && input) input = "";
      else if (key === "submit" && input.length === DIGITS) {
        readFailures();
        if (failures >= LIMIT) {
          input = "";
          phase = "blocked";
        } else if (input === accessCode) {
          saveFailures(0);
          verified = true;
          try { storage?.setItem(VERIFIED_KEY, "true"); }
          catch { storage = null; }
          input = "";
          phase = "granted";
        } else {
          saveFailures(failures + 1);
          phase = failures === LIMIT ? "lockdown" : failures === LIMIT - 1 ? "warning" : "denied";
          if (phase === "lockdown") input = "";
        }
      } else return false;
      return true;
    }

    function retry() {
      if (phase === "denied" || phase === "warning") open();
    }

    return { open, press, retry, isVerified, get phase() { return phase; }, get length() { return input.length; } };
  }

  const messages = {
    entry: ["— ENTER ACCESS CODE —"],
    denied: ["ACCESS DENIED", "INVALID ACCESS CODE"],
    warning: ["ACCESS DENIED", "FINAL WARNING"],
    lockdown: ["SECURITY LOCKDOWN", "TERMINAL LOCKED"],
    blocked: ["ACCESS BLOCKED", "CONTACT ADMINISTRATOR"],
    granted: ["ACCESS GRANTED", "WELCOME, COMMANDER."]
  };
  const tones = {
    digit: { wave: "sine", peak: .13, notes: [[1280, .06, 0]] },
    erase: { wave: "triangle", peak: .10, notes: [[480, .065, 0]] },
    granted: { wave: "triangle", peak: .15, notes: [[659, .08, .01], [880, .09, .01], [1319, .24, 0]] },
    denied: { wave: "square", peak: .085, notes: [[175, .11, .06], [130, .22, 0]] },
    lockdown: { wave: "triangle", peak: .13, notes: [[230, .16, .035], [390, .16, .035], [230, .27, 0]] }
  };
  const keyboard = { Backspace: "backspace", Delete: "clear", Enter: "submit", Escape: "back" };

  function browserStorage() {
    try { return window.localStorage; }
    catch { return null; }
  }

  function createGLPasskeyConsole(root, { onBack, onGranted }) {
    const model = createPasskeyState(ACCESS_CODE, browserStorage());
    const display = root.querySelector("canvas");
    const ctx = display.getContext("2d");
    const pad = root.querySelector(".passkey-pad");
    const buttons = new Map([...pad.querySelectorAll("button")].map(button => [button.dataset.key, button]));
    const status = root.querySelector(".passkey-status");
    const heading = root.querySelector("h1");
    const backButton = root.querySelector(".passkey-back");
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const font = '"THS VRAM Damage", "DotGothic16", monospace';
    let audio;
    let resultTimer = 0;
    let keyTimer = 0;
    let pressedButton;

    function sound(tone) {
      const Audio = window.AudioContext || window.webkitAudioContext;
      if (!Audio) return;
      try {
        audio ??= new Audio();
        if (audio.state !== "running") void audio.resume().catch(() => {});
        const { wave, peak, notes } = tones[tone];
        let start = audio.currentTime + .01;
        for (const [frequency, duration, gap] of notes) {
          const end = start + duration;
          const oscillator = audio.createOscillator();
          const gain = audio.createGain();
          oscillator.type = wave;
          oscillator.frequency.value = frequency;
          gain.gain.setValueAtTime(.001, start);
          gain.gain.linearRampToValueAtTime(peak, start + .004);
          gain.gain.exponentialRampToValueAtTime(peak * .6, start + duration * .55);
          gain.gain.exponentialRampToValueAtTime(.001, end);
          oscillator.connect(gain).connect(audio.destination);
          oscillator.start(start);
          oscillator.stop(end);
          start = end + gap;
        }
      } catch {
        // Input stays available if the browser does not allow sound.
      }
    }

    function draw() {
      const { width, height } = display;
      ctx.clearRect(0, 0, width, height);
      ctx.imageSmoothingEnabled = false;
      const { phase, length } = model;
      const color = phase === "entry" ? "#bafff1" : phase === "granted" ? "#9bff92" : "#ff7884";
      ctx.fillStyle = ctx.strokeStyle = ctx.shadowColor = color;
      ctx.shadowBlur = 9;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const lines = messages[phase];
      ctx.font = `24px ${font}`;
      ctx.fillText(lines[0], width / 2, phase === "entry" ? 43 : 56, width - 42);
      if (phase === "entry") {
        ctx.font = `33px ${font}`;
        ctx.lineWidth = 3;
        for (let i = 0; i < DIGITS; i++) {
          const x = width / 2 + (i - 3.5) * 45;
          if (i < length) ctx.fillText("*", x, 100);
          else ctx.strokeRect(x - 15, 85, 30, 30);
        }
      } else {
        ctx.font = `19px ${font}`;
        ctx.fillText(lines[1], width / 2, 104, width - 42);
      }
    }

    function render() {
      root.dataset.phase = model.phase;
      for (const [key, button] of buttons) {
        button.disabled = model.phase !== "entry" || (key === "submit" && model.length !== DIGITS);
      }
      backButton.disabled = ["granted", "denied", "warning", "lockdown"].includes(model.phase);
      status.textContent = model.phase === "entry"
        ? `Enter access code. ${model.length} of ${DIGITS} digits entered.`
        : messages[model.phase].join(". ");
      draw();
    }

    function flash(key) {
      pressedButton?.classList.remove("is-pressed");
      clearTimeout(keyTimer);
      pressedButton = buttons.get(key);
      pressedButton?.classList.add("is-pressed");
      keyTimer = setTimeout(() => pressedButton?.classList.remove("is-pressed"), 130);
    }

    function leave() {
      clearTimeout(resultTimer);
      root.classList.remove("is-leaving", "is-alarming");
      root.hidden = true;
    }

    function handle(key) {
      if (key === "back") {
        if (backButton.disabled) return;
        leave();
        onBack();
        return;
      }
      if (!model.press(key)) return;
      render();
      if (key !== "submit") {
        flash(key === "clear" ? "backspace" : key);
        sound(isDigit(key) ? "digit" : "erase");
        return;
      }
      switch (model.phase) {
        case "granted":
          sound("granted");
          resultTimer = setTimeout(() => {
            root.classList.add("is-leaving");
            resultTimer = setTimeout(() => {
              leave();
              onGranted();
            }, motion.matches ? 0 : FADE_TIME);
          }, RESULT_TIME);
          break;
        case "lockdown":
          root.classList.add("is-alarming");
          sound("lockdown");
          resultTimer = setTimeout(() => {
            root.classList.remove("is-alarming");
            backButton.disabled = false;
          }, RESULT_TIME);
          break;
        case "denied":
        case "warning":
          sound("denied");
          resultTimer = setTimeout(() => {
            model.retry();
            render();
            heading.focus({ preventScroll: true });
          }, RESULT_TIME);
          break;
      }
    }

    pad.addEventListener("click", event => {
      const key = event.target.closest("button")?.dataset.key;
      if (key) handle(key);
    });
    backButton.addEventListener("click", () => handle("back"));
    document.addEventListener("keydown", event => {
      if (root.hidden || event.ctrlKey || event.altKey || event.metaKey) return;
      const action = isDigit(event.key) ? event.key : keyboard[event.key];
      if (!action) return;
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) handle(action);
    }, true);

    return {
      isVerified: model.isVerified,
      open() {
        model.open();
        root.hidden = false;
        render();
        heading.focus({ preventScroll: true });
        document.fonts?.load(`24px ${font}`).then(() => {
          if (!root.hidden) draw();
        }).catch(() => {});
      }
    };
  }

  globalThis.createGLPasskeyConsole = createGLPasskeyConsole;
  globalThis.createGLPasskeyState = createPasskeyState;
}());
