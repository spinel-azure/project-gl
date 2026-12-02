(function () {
  "use strict";

  const family = '"THS VRAM Damage", Consolas, monospace';
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  document.fonts?.load('28px "THS VRAM Damage"', "0123456789").catch(() => {});

  function draw(context, { amount, shield, x, y, size, ascent, progress }) {
    if (!amount || progress < 0 || progress >= 1) return;
    const lift = reduceMotion.matches ? 0 : ascent * (1 - (1 - progress) ** 2);
    context.save();
    context.globalAlpha = progress < .64 ? 1 : (1 - progress) / .36;
    context.font = size + "px " + family;
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.lineJoin = "round";
    context.lineWidth = size * .19;
    context.strokeStyle = "#1b1512";
    context.fillStyle = shield ? "#a8e9ff" : "#ffe09a";
    context.strokeText(String(amount), Math.round(x), Math.round(y - lift));
    context.fillText(String(amount), Math.round(x), Math.round(y - lift));
    context.restore();
  }

  globalThis.drawGLDamage = draw;
}());
