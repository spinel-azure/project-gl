(function () {
  "use strict";

  globalThis.createGLBgmPlayer = function (tracks, onError) {
    const volume = .32;
    const fadeOut = 220;
    const fadeIn = 380;
    let selected = null;
    let frame = 0;
    let revision = 0;

    for (const track of tracks) track.volume = 0;

    function pause(track) {
      track.pause();
      track.volume = 0;
    }

    function select(next, { fromStart = false } = {}) {
      if (selected === next && (!next || !fromStart)) return;
      selected = next;
      const request = ++revision;
      cancelAnimationFrame(frame);
      const outgoing = tracks.filter(track => track !== next && !track.paused && track.volume > 0);
      for (const track of tracks) {
        if (track !== next && (!next || !outgoing.includes(track))) pause(track);
      }
      if (!next) return;

      if (fromStart) next.volume = 0;
      const startVolume = next.volume;
      const tail = outgoing.map(track => [track, track.volume]);
      const delay = tail.length ? fadeOut : 0;
      const start = performance.now();
      let rewindAtFadeIn = fromStart;

      // Start silently during the original click so media playback can use its user activation.
      next.play().catch(error => {
        if (request !== revision) return;
        select(null);
        onError(error);
      });

      function animate(now) {
        const elapsed = now - start;
        if (elapsed < delay) {
          for (const [track, initial] of tail) track.volume = initial * (1 - elapsed / delay);
        } else {
          for (const [track] of tail) {
            if (!track.paused) pause(track);
          }
          if (rewindAtFadeIn) {
            // Preserve the opening while the incoming track plays silently under the fade-out.
            next.currentTime = 0;
            rewindAtFadeIn = false;
          }
          const progress = Math.min(1, (elapsed - delay) / fadeIn);
          next.volume = startVolume + (volume - startVolume) * progress;
        }
        if (elapsed < delay + fadeIn) frame = requestAnimationFrame(animate);
      }
      frame = requestAnimationFrame(animate);
    }

    return { select };
  };
}());
