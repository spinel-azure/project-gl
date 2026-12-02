(function () {
  "use strict";

  function createStep(sampleRate, variant) {
    const wave = new Float32Array(Math.ceil(sampleRate * .38));
    const tau = 2 * Math.PI;
    const pitch = variant % 2 ? .94 : 1;
    const bodyFrequency = (variant < 2 ? 59 : 53) * pitch;
    const gritFilter = 1 - Math.exp(-tau * 880 / sampleRate);
    let random = (variant + 1) * 103397;
    let grit = 0;
    for (let i = 0; i < wave.length; i++) {
      const time = i / sampleRate;
      random = (Math.imul(random, 1664525) + 1013904223) >>> 0;
      const noise = random / 2147483648 - 1;
      grit += (noise - grit) * gritFilter;
      const onset = Math.min(time / .006, 1);
      const body = .67 * Math.sin(tau * (bodyFrequency * time + 1.55 * (1 - Math.exp(-time * 25)))) *
        Math.exp(-time * 17);
      const metal = .19 * (Math.sin(tau * 307 * pitch * time) + .6 * Math.sin(tau * 641 * pitch * time)) *
        Math.exp(-time * 36);
      const settle = Math.max(0, time - .049);
      const joint = .145 * Math.sin(tau * (153 * settle + 1.4 * (1 - Math.exp(-settle * 32)))) *
        Math.min(settle / .009, 1) * Math.exp(-settle * 23);
      const gravel = grit * (.53 * Math.exp(-time * 27) + .23 * Math.min(settle / .007, 1) * Math.exp(-settle * 16));
      wave[i] = onset * (body + metal + joint + gravel) * Math.min(1, (.38 - time) * 50);
    }
    return wave;
  }

  globalThis.createGLStep = createStep;
}());
