'use strict';

const mode = document.documentElement.dataset.mode;
const byId = (id) => document.getElementById(id);

function hard() {
  const svg = byId('yard');
  const idle = byId('idle');
  const blast = byId('blast');
  const aim = byId('aim');
  const targets = [...svg.querySelectorAll('.target')];
  const errors = byId('errors');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let idleTimer, firing = false;
  const resetIdle = () => {
    idle.hidden = true;
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => { idle.hidden = false; }, 3000);
  };
  const toYard = ({ clientX, clientY }) => new DOMPoint(clientX, clientY)
    .matrixTransform(svg.getScreenCTM().inverse());
  const center = (target) => target.dataset.error.split(' ').map(Number);

  function shoot(target, x, y) {
    if (firing || target.classList.contains('broken')) return;
    firing = true;
    aim.setAttribute('visibility', 'hidden');
    resetIdle();
    const eyes = svg.classList.contains('changed') ? [[794, 634], [888, 634]] : [[808, 629], [909, 634]];
    blast.querySelectorAll('path').forEach((path, i) => {
      const [ex, ey] = eyes[i % 2];
      path.setAttribute('d', `M${ex} ${ey}L${x} ${y}`);
    });
    byId('impact').setAttribute('cx', x);
    byId('impact').setAttribute('cy', y);
    blast.setAttribute('visibility', 'visible');
    window.setTimeout(() => {
      const [labelX, labelY] = center(target);
      target.classList.add('broken');
      target.setAttribute('aria-disabled', 'true');
      target.setAttribute('aria-label', target.dataset.name + ': ERROR');
      const label = document.createElementNS(svg.namespaceURI, 'text');
      label.setAttribute('class', 'error-word');
      label.setAttribute('x', labelX);
      label.setAttribute('y', labelY);
      label.setAttribute('text-anchor', 'middle');
      label.setAttribute('transform', `rotate(-9 ${labelX} ${labelY})`);
      label.textContent = 'ERROR';
      errors.append(label);
      svg.classList.add('changed');
      blast.setAttribute('visibility', 'hidden');
      firing = false;
    }, reduced.matches ? 35 : 240);
  }

  window.addEventListener('pointermove', resetIdle, { passive: true });
  window.addEventListener('pointerdown', resetIdle, { passive: true });
  window.addEventListener('keydown', resetIdle);
  svg.addEventListener('pointermove', (event) => {
    const target = event.target.closest('.target:not(.broken)');
    if (!target || event.pointerType === 'touch') {
      aim.setAttribute('visibility', 'hidden');
      return;
    }
    const { x, y } = toYard(event);
    aim.setAttribute('transform', `translate(${x} ${y})`);
    aim.setAttribute('visibility', 'visible');
  });
  svg.addEventListener('pointerleave', () => aim.setAttribute('visibility', 'hidden'));
  for (const target of targets) {
    target.addEventListener('click', (event) => {
      const { x, y } = toYard(event);
      shoot(target, x, y);
    });
    target.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      shoot(target, ...center(target));
    });
  }
  resetIdle();
}

function erect() {
  const audio = byId('audio');
  const button = byId('sound');
  audio.loop = true;
  audio.playbackRate = 0.62;
  audio.preservesPitch = false;
  audio.volume = 0.46;
  function play() {
    audio.play().then(() => { button.hidden = true; }, () => { button.hidden = false; });
  }
  button.addEventListener('click', play);
  const eyes = [...document.querySelectorAll('.eye')];
  const centerEyes = () => eyes.forEach((eye) => {
    eye.style.setProperty('--x', '0');
    eye.style.setProperty('--y', '0');
  });
  function follow({ clientX, clientY }) {
    for (const eye of eyes) {
      const bounds = eye.getBoundingClientRect();
      const dx = clientX - (bounds.left + bounds.width / 2);
      const dy = clientY - (bounds.top + bounds.height / 2);
      const divisor = Math.max(100, Math.hypot(dx, dy));
      eye.style.setProperty('--x', dx / divisor * bounds.width * .25 + 'px');
      eye.style.setProperty('--y', dy / divisor * bounds.height * .25 + 'px');
    }
  }
  window.addEventListener('pointermove', follow, { passive: true });
  window.addEventListener('pointerdown', follow, { passive: true });
  document.documentElement.addEventListener('pointerleave', centerEyes);
  window.addEventListener('blur', centerEyes);
  play();
}

function nightmare() {
  const stage = byId('dark');
  const audio = byId('audio');
  const button = byId('enter');
  audio.volume = 0.67;
  let clock, context, drawing, completed = false;
  function finish() {
    if (completed) return;
    completed = true;
    stage.classList.add('ended');
    window.close();
  }
  function show() {
    button.hidden = true;
    clearTimeout(clock);
    clock = setTimeout(() => {
      if (drawing) {
        try {
          const source = context.createBufferSource(), gain = context.createGain();
          source.buffer = drawing;
          gain.gain.value = 0.67;
          source.connect(gain).connect(context.destination);
          source.onended = finish;
          source.start();
          return;
        } catch { /* try the media fallback */ }
      }
      audio.play().catch(() => { button.hidden = false; });
    }, 2000);
  }
  audio.addEventListener('ended', finish, { once: true });
  show();
  button.addEventListener('click', async () => {
    if (completed) return;
    button.hidden = true;
    clearTimeout(clock);
    const AudioEngine = window.AudioContext || window.webkitAudioContext;
    if (AudioEngine) {
      try {
        context ??= new AudioEngine();
        await context.resume();
        if (!drawing) {
          const reply = await fetch(audio.currentSrc || audio.src);
          if (!reply.ok) throw new Error('Audio unavailable');
          drawing = await context.decodeAudioData(await reply.arrayBuffer());
        }
      } catch { drawing = null; }
    }
    if (!drawing) {
      try {
        const old = audio.muted;
        audio.muted = true;
        await audio.play();
        audio.pause();
        audio.currentTime = 0;
        audio.muted = old;
      } catch {
        audio.muted = false;
        button.hidden = false;
        return;
      }
    }
    show();
  });
}

({ hard, erect, nightmare })[mode]?.();
