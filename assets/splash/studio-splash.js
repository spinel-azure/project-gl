// One invocation per page load. The host supplies its audio level and confirm-button edge.
function playStudioSplash(container, { assetRoot, volume = 1, confirm = () => false }) {
  const canvas = container.querySelector('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) return Promise.resolve();
  ctx.imageSmoothingEnabled = false;
  const logo = new Image();
  logo.src = assetRoot + 'spinel_logo.avif';
  const sound = volume > 0 ? new Audio(assetRoot + 'spinel_splash.wav') : null;
  if (sound) {
    sound.preload = 'auto';
    sound.volume = Math.min(1, volume);
    sound.load();
  }
  // Coordinates follow the supplied master art, including the star above the letter I.
  const ring = [[314,535],[277,560],[246,596],[242,623],[263,646],[309,653],
    [374,652],[452,640],[532,624],[622,600],[710,564],[798,521],[871,478],
    [941,425],[995,371],[1024,317],[1022,278],[1003,257],[973,250],[941,250],[911,255]];
  const width = Math.round(Math.min(canvas.width*.80, canvas.height*.80*1164/988));
  const height = Math.round(width*988/1164);
  const x = Math.round((canvas.width-width)/2), y = Math.round((canvas.height-height)/2);
  const scale = width/1164;
  const clamp = n => Math.max(0, Math.min(1,n));
  // The AVIF adds seven pixels of left padding and five above the original artwork.
  function drawLogo(paint, left, top) {
    paint.drawImage(logo, 7, 5, 1164, 988, left, top, width, height);
  }
  let gem, wordmark;
  function prepareLayers() {
    function layer() {
      const c = document.createElement('canvas');
      c.width = width; c.height = height;
      const paint = c.getContext('2d');
      paint.imageSmoothingEnabled = false;
      drawLogo(paint,0,0);
      return [c,paint];
    }
    const [a,ga] = layer(), [b,gb] = layer();
    const split = Math.round((838-128)*scale);
    const notchX = Math.round((485-46)*scale), notchEnd = Math.round((594-46)*scale);
    const notchY = Math.round((792-128)*scale);
    ga.clearRect(0,split,width,height);
    ga.clearRect(notchX,notchY,notchEnd-notchX,split-notchY);
    gb.clearRect(0,0,width,notchY);
    gb.clearRect(0,notchY,notchX,split-notchY);
    gb.clearRect(notchEnd,notchY,width-notchEnd,split-notchY);
    gem = a; wordmark = b;
  }
  function pixel(px,py,size,color) {
    ctx.fillStyle = color;
    ctx.fillRect(x+Math.round((px-46)*scale), y+Math.round((py-128)*scale),size,size);
  }
  function draw(t) {
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#fff'; ctx.fillRect(0,0,canvas.width,canvas.height);
    const fade = clamp((4-t)/.5);
    ctx.globalAlpha = clamp(t/.5)*fade;
    if (!gem) {
      drawLogo(ctx,x,y);
    } else {
      ctx.drawImage(gem,x,y);
      ctx.globalAlpha = clamp((t-1.5)/.5)*fade;
      ctx.drawImage(wordmark,x,y);
      ctx.globalAlpha = 1;
      if (t >= .5 && t < 1.2) {
        const pos = (t-.5)/.7*(ring.length-1);
        for (let tail=3; tail>=0; tail--) {
          const step = pos-tail*.20;
          if (step<0) continue;
          const i = Math.floor(step), f = step-i;
          const [ax,ay] = ring[i], [bx,by] = ring[i+1];
          pixel(ax+(bx-ax)*f,ay+(by-ay)*f,Math.max(1,Math.round((13-2*tail)*scale)),tail===0?'#fff':'#ffb8e0');
        }
      } else if (t >= 1.2 && t < 1.5) {
        // Expand the white star into the adjacent magenta facets during the accent.
        const pulse = Math.sin((t-1.2)/.3*Math.PI);
        const reach = Math.round(112*scale*pulse);
        const core = Math.max(1,Math.round(38*scale*pulse));
        const cx = x+Math.round((763-46)*scale), cy = y+Math.round((259-128)*scale);
        ctx.fillStyle = '#fff';
        for (let row=-reach; row<=reach; row++) {
          const distance = Math.abs(row);
          const halfWidth = distance < core
            ? Math.round(core+(reach-core)*(1-distance/core)**2)
            : Math.round(core*(1-(distance-core)/Math.max(1,reach-core))**2);
          ctx.fillRect(cx-halfWidth,cy+row,2*halfWidth+1,1);
        }
      }
    }
    ctx.globalAlpha = 1;
  }
  return new Promise(resolve => {
    let frame, start, finished = false;
    let soundButton, audioRequestedAt;
    const entered = performance.now();
    const events = new AbortController();
    const options = { capture:true, signal:events.signal };
    function finish() {
      if (finished) return;
      finished = true;
      cancelAnimationFrame(frame);
      events.abort();
      soundButton?.remove();
      if (sound) {
        sound.pause();
        sound.removeAttribute('src');
        sound.load();
      }
      resolve();
    }
    function startSound(onFailure) {
      audioRequestedAt = performance.now();
      sound.play().then(() => {
        if (finished || audioRequestedAt === undefined) return;
        start = performance.now();
        audioRequestedAt = undefined;
        soundButton?.remove();
      }, error => {
        if (finished || audioRequestedAt === undefined) return;
        start = performance.now();
        audioRequestedAt = undefined;
        onFailure(error);
      });
    }
    function offerSound(error) {
      if (finished || error.name !== 'NotAllowedError' || soundButton) return;
      soundButton = document.createElement('button');
      soundButton.type = 'button';
      soundButton.className = 'splash-play-sound';
      soundButton.textContent = '音ありで再生';
      container.append(soundButton);
      soundButton.addEventListener('click', e => {
        e.preventDefault();
        e.stopPropagation();
        soundButton.disabled = true;
        sound.currentTime = 0;
        // iOS requires play() in the click. Wait for playback before revealing the logo.
        draw(0);
        startSound(() => { soundButton.disabled = false; });
      }, { signal:events.signal });
    }
    function skip(e) {
      if (soundButton && e.target === soundButton && e.key !== 'Escape') return;
      if (e.type === 'keydown' && !['Enter',' ','Escape'].includes(e.key)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      finish();
    }
    window.addEventListener('keydown',skip,options);
    container.addEventListener('click',skip,options);
    function tick(now) {
      try {
        if (confirm()) return finish();
        if (start === undefined) {
          if (!logo.complete) {
            if (now-entered >= 4000) return finish();
            frame = requestAnimationFrame(tick);
            return;
          }
          if (!logo.naturalWidth) return finish();
          try { prepareLayers(); } catch { gem = wordmark = null; }
          start = performance.now();
          if (sound) startSound(offerSound);
        }
        if (audioRequestedAt !== undefined) {
          if (now-audioRequestedAt < 4000) {
            frame = requestAnimationFrame(tick);
            return;
          }
          audioRequestedAt = undefined;
          sound.pause();
          soundButton?.remove();
          start = now;
        }
        const t = Math.max(0,(now-start)/1000);
        if (t >= 4) return finish();
        draw(t);
        frame = requestAnimationFrame(tick);
      } catch { finish(); }
    }
    frame = requestAnimationFrame(tick);
  });
}

// Keep the covered title out of the focus order until the logo finishes.
const studioSplash = document.getElementById('studio-splash');
const splashTitle = studioSplash.dataset.title
  ? document.querySelector(studioSplash.dataset.title)
  : null;
if (splashTitle) splashTitle.inert = true;

const studioSplashDone = Promise.resolve()
  .then(() => playStudioSplash(studioSplash, { assetRoot: './assets/splash/' }))
  .catch(error => console.warn('Studio splash skipped', error))
  .finally(() => {
    studioSplash.hidden = true;
    if (splashTitle) splashTitle.inert = false;
  });
