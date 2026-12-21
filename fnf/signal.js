'use strict';

const mode = document.documentElement.dataset.mode;
const byId = (id) => document.getElementById(id);

function hard() {
  const svg = byId('yard');
  const idle = byId('idle');
  const shout = byId('shot-audio');
  let lastPitch = -1;
  const pitches = [0.80, 0.94, 1.06, 1.23];
  function playScream() {
    if (!shout) return;
    let pitch = Math.floor(Math.random() * (pitches.length - (lastPitch < 0 ? 0 : 1)));
    if (lastPitch >= 0 && pitch >= lastPitch) pitch++;
    lastPitch = pitch;
    shout.volume = 0.65;
    shout.preservesPitch = false;
    shout.webkitPreservesPitch = false;
    shout.playbackRate = pitches[pitch];
    shout.currentTime = 0;
    shout.play().catch(() => {});
  }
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
    const eyes = svg.classList.contains('changed') ? [[802, 662], [907, 659]] : [[815, 652], [910, 656]];
    blast.querySelectorAll('path').forEach((path, i) => {
      const [ex, ey] = eyes[i % 2];
      path.setAttribute('d', `M${ex} ${ey}L${x} ${y}`);
    });
    byId('impact').setAttribute('cx', x);
    byId('impact').setAttribute('cy', y);
    blast.setAttribute('visibility', 'visible');
    playScream();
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
  const portrait = document.querySelector('.actor-photo');
  const eyes = [...portrait.querySelectorAll('.photo-eye')];
  const centerEyes = () => eyes.forEach((eye) => eye.firstElementChild.removeAttribute('transform'));
  function follow({ clientX, clientY }) {
    const matrix = portrait.getScreenCTM();
    if (!matrix) return;
    const point = new DOMPoint(clientX, clientY).matrixTransform(matrix.inverse());
    for (const eye of eyes) {
      const dx = point.x - Number(eye.dataset.x);
      const dy = point.y - Number(eye.dataset.y);
      const divisor = Math.max(70, Math.hypot(dx, dy));
      eye.firstElementChild.setAttribute('transform', `translate(${dx / divisor * 7} ${dy / divisor * 3.2})`);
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
  const hint = byId('warning');
  audio.volume = 0.67;
  let ready = false;

  function removeGestureListeners() {
    window.removeEventListener('pointerup', start);
    window.removeEventListener('keydown', onKey);
  }

  function start() {
    if (!ready || audio.ended || !audio.paused) return;
    // A fresh tab may block audible autoplay until a real click, tap, or key press.
    // Retry directly inside the gesture if the automatic attempt was blocked.
    audio.play().catch((error) => {
      if (hint && audio.paused && error.name === 'NotAllowedError') hint.hidden = false;
    });
  }

  function onKey(event) {
    if (!event.repeat && !event.altKey && !event.ctrlKey && !event.metaKey) start();
  }

  window.addEventListener('pointerup', start, { passive: true });
  window.addEventListener('keydown', onKey);
  audio.addEventListener('playing', () => {
    if (hint) hint.hidden = true;
    removeGestureListeners();
  }, { once: true });
  audio.addEventListener('ended', () => {
    stage.classList.add('ended');
    window.close();
  }, { once: true });

  window.setTimeout(() => {
    ready = true;
    start();
  }, 2000);
}

({ hard, erect, nightmare })[mode]?.();
