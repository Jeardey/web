(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const local = ['localhost', '127.0.0.1'].includes(location.hostname);
  const endpoint = window.LIVEVOICE_RELAY_URL || (local ? 'ws://127.0.0.1:8787/room' : '');
  const canvas = $('waveform-canvas');
  const paint = canvas.getContext('2d');
  const sources = new Set();
  const contextType = window.AudioContext || window.webkitAudioContext;
  let ws, io, analyser, wave, mic, capture, captureNode, micInput, generation = 0;
  let admin = false, broadcasting = false, starting = false, live = false, muted = false;
  let heartbeat, reconnectTimer, toastTimer, nextTime = 0, retry = 1000;
  let pendingLogin = false, pendingChat = false, waitingForState = true, lastHeard = 0;

  const connected = () => ws?.readyState === WebSocket.OPEN;
  const show = (id, value) => $(id).classList.toggle('hidden', !value);
  function toast(message) {
    $('toast').textContent = message;
    show('toast', true);
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => show('toast', false), 3000);
  }
  function send(data) {
    if (!connected()) return false;
    ws.send(JSON.stringify(data));
    return true;
  }
  function update() {
    const ready = connected() && !waitingForState;
    const onAir = ready && live;
    const status = !endpoint ? 'NOT CONFIGURED' : !ready ? 'CONNECTING' : onAir ? 'ADMIN LIVE' : 'WAITING FOR ADMIN';
    $('header-air-text').textContent = $('stage-status-text').textContent = status;
    for (const id of ['header-air-dot', 'stage-status-dot']) {
      $(id).classList.toggle('bg-slate-500', !onAir);
      $(id).classList.toggle('bg-emerald-400', onAir);
      $(id).classList.toggle('animate-pulse', onAir);
    }
    $('stage-subtext').textContent = !endpoint ? 'The shared room has not been configured yet.'
      : !ready ? 'Waiting for the shared room connection.'
      : broadcasting && onAir ? 'Your microphone is broadcasting to the room.'
      : admin ? 'Click Start Mic / Talk to broadcast.'
      : onAir ? 'Admin is speaking live.' : 'You’re in the shared room. Audio starts when the admin goes live.';
    $('room-note').textContent = ready ? 'Live chat • nothing is saved' : 'Chat is available when the room connects';
    $('chat-input').disabled = $('chat-form').querySelector('button').disabled = !ready;
    $('admin-login-btn').disabled = !ready;
    $('admin-mic-btn').disabled = !ready || starting;
    $('admin-password-form').querySelector('button[type=submit]').disabled = pendingLogin;
    $('listener-toggle-label').textContent = muted ? 'Muted' : io?.state === 'running' ? 'Audio On' : 'Enable Audio';
    $('listener-toggle-btn').setAttribute('aria-pressed', String(muted));
    $('admin-mic-label').textContent = starting ? 'Connecting Mic…' : broadcasting ? 'Stop Mic' : 'Start Mic / Talk';
    show('mic-icon-on', broadcasting);
    show('mic-icon-off', !broadcasting);
    show('admin-login-btn', !admin);
    show('admin-session-controls', admin);
    $('admin-session-controls').classList.toggle('flex', admin);
    show('admin-mic-btn', admin);
    $('admin-mic-btn').classList.toggle('inline-flex', admin);
    show('listener-toggle-btn', !admin);
    show('autoplay-banner', onAir && !admin && !muted && io?.state !== 'running');
    show('waveform-overlay', !onAir);
  }

  function appendChat({ sender, text, admin: authorIsAdmin }) {
    const row = document.createElement('div');
    row.className = 'flex items-baseline gap-2 text-xs sm:text-sm';
    const name = document.createElement('span');
    name.className = 'font-semibold shrink-0 ' + (authorIsAdmin ? 'text-amber-300' : 'text-indigo-300');
    name.textContent = sender + ':';
    const body = document.createElement('span');
    body.className = 'text-slate-200 break-words min-w-0';
    body.textContent = text;
    row.append(name, body);
    const list = $('chat-inner');
    list.append(row);
    while (list.children.length > 100) list.firstElementChild.remove();
    $('chat-messages').scrollTop = $('chat-messages').scrollHeight;
  }

  function stopPlayback() {
    for (const source of sources) {
      try { source.stop(); } catch { /* already stopped */ }
    }
    sources.clear();
    nextTime = 0;
  }

  async function enableAudio() {
    muted = false;
    try {
      if (!contextType) throw new Error('Unsupported browser');
      if (!io) {
        io = new contextType();
        analyser = io.createAnalyser();
        analyser.fftSize = 256;
        wave = new Uint8Array(analyser.fftSize);
        analyser.connect(io.destination);
        io.onstatechange = update;
      }
      await io.resume();
    } catch { toast('Audio is unavailable in this browser.'); }
    update();
  }

  function play(frame) {
    if (!live || muted || admin || io?.state !== 'running' || frame.byteLength !== 4800) return;
    if (nextTime > io.currentTime + 0.6) stopPlayback();
    const buffer = io.createBuffer(1, 2400, 24000);
    const samples = buffer.getChannelData(0);
    const pcm = new DataView(frame);
    for (let i = 0; i < samples.length; i++) samples[i] = pcm.getInt16(i * 2, true) / 32768;
    const source = io.createBufferSource();
    source.buffer = buffer;
    source.connect(analyser);
    sources.add(source);
    source.onended = () => { sources.delete(source); source.disconnect(); };
    nextTime = Math.max(nextTime, io.currentTime + 0.10);
    source.start(nextTime);
    nextTime += buffer.duration;
  }

  function stopMic(notify = true) {
    ++generation;
    if (notify && broadcasting) send({ type: 'live', on: false });
    broadcasting = starting = false;
    if (captureNode) {
      captureNode.port.onmessage = null;
      captureNode.disconnect();
    }
    micInput?.disconnect();
    mic?.getTracks().forEach(track => track.stop());
    capture?.close().catch(() => {});
    mic = capture = captureNode = micInput = null;
    update();
  }

  async function startMic() {
    if (!admin || !connected() || starting) return;
    const attempt = ++generation;
    starting = true;
    update();
    try {
      if (!contextType || !navigator.mediaDevices?.getUserMedia) throw new Error('Microphone unavailable');
      const ac = capture = new contextType({ sampleRate: 24000 });
      if (ac.sampleRate !== 24000 || !ac.audioWorklet) throw new Error('Audio capture unsupported');
      await ac.resume();
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1 } });
      if (attempt !== generation) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      mic = stream;
      await ac.audioWorklet.addModule('/cool/mic-worklet.js');
      if (attempt !== generation) return;
      if (!admin || !connected()) throw new Error('Room disconnected');
      const node = captureNode = new AudioWorkletNode(ac, 'livevoice-mic', {
        numberOfInputs: 1, numberOfOutputs: 1, channelCount: 1, channelCountMode: 'explicit'
      });
      const silent = ac.createGain();
      silent.gain.value = 0;
      micInput = ac.createMediaStreamSource(stream);
      micInput.connect(node).connect(silent).connect(ac.destination);
      for (const track of stream.getAudioTracks()) track.addEventListener('ended', () => stopMic(), { once: true });
      node.port.onmessage = ({ data }) => {
        if (broadcasting && live && connected() && ws.bufferedAmount < 48000) ws.send(data);
      };
      broadcasting = send({ type: 'live', on: true });
      if (!broadcasting) throw new Error('Room disconnected');
      starting = false;
      update();
    } catch {
      if (attempt !== generation) return;
      stopMic();
      toast('Couldn’t start the microphone. Check browser support and permission.');
    }
  }

  function connect() {
    if (!endpoint) return update();
    let url;
    try {
      url = new URL(endpoint);
      if (url.protocol !== 'wss:' && !(local && url.protocol === 'ws:' &&
          ['localhost', '127.0.0.1'].includes(url.hostname))) throw new Error();
    } catch {
      toast('The room relay URL is invalid.');
      $('header-air-text').textContent = $('stage-status-text').textContent = 'CHECK CONFIG';
      return;
    }
    waitingForState = true;
    const socket = ws = new WebSocket(url);
    socket.binaryType = 'arraybuffer';
    const connectTimeout = setTimeout(() => socket.close(), 12000);
    socket.onopen = () => {
      lastHeard = Date.now();
      heartbeat = setInterval(() => {
        if (Date.now() - lastHeard > 75000) socket.close();
        else socket.send('ping');
      }, 25000);
    };
    socket.onmessage = ({ data }) => {
      lastHeard = Date.now();
      if (data instanceof ArrayBuffer) return play(data);
      if (data === 'pong') return;
      let event;
      try { event = JSON.parse(data); } catch { return; }
      switch (event.type) {
        case 'state':
          waitingForState = false;
          clearTimeout(connectTimeout);
          retry = 1000;
          live = event.live;
          $('guest-count-label').textContent = String(event.guests);
          if (!live) stopPlayback();
          update();
          break;
        case 'role':
          pendingLogin = false;
          admin = event.admin;
          if (admin) {
            stopPlayback();
            show('admin-login-popover', false);
          } else if (starting || broadcasting) stopMic(false);
          update();
          break;
        case 'chat':
          appendChat(event);
          break;
        case 'error':
          if (event.action === 'login') {
            pendingLogin = false;
            $('admin-login-error').textContent = event.message;
            show('admin-login-error', true);
            update();
          } else {
            pendingChat = false;
            toast(event.message);
          }
          break;
        case 'sent':
          if (pendingChat && $('chat-input').value.trim() === event.text) $('chat-input').value = '';
          pendingChat = false;
          break;
      }
    };
    socket.onclose = () => {
      clearTimeout(connectTimeout);
      clearInterval(heartbeat);
      waitingForState = true;
      if (admin) toast('Room disconnected. Log in again before going live.');
      admin = live = pendingChat = pendingLogin = false;
      stopMic(false);
      stopPlayback();
      $('guest-count-label').textContent = '–';
      show('admin-login-popover', false);
      update();
      reconnectTimer = setTimeout(connect, retry);
      retry = Math.min(15000, retry * 2);
    };
  }

  $('admin-login-btn').addEventListener('click', () => {
    show('admin-login-error', false);
    show('admin-login-popover', $('admin-login-popover').classList.contains('hidden'));
    $('admin-password-input').focus();
  });
  $('close-popover-btn').addEventListener('click', () => {
    $('admin-password-input').value = '';
    show('admin-login-popover', false);
  });
  $('admin-password-form').addEventListener('submit', event => {
    event.preventDefault();
    if (pendingLogin) return;
    pendingLogin = send({ type: 'login', password: $('admin-password-input').value });
    $('admin-password-input').value = '';
    show('admin-login-error', false);
    update();
  });
  $('admin-logout-btn').addEventListener('click', () => {
    stopMic();
    send({ type: 'logout' });
  });
  $('admin-mic-btn').addEventListener('click', () => broadcasting ? stopMic() : startMic());
  $('enable-audio-btn').addEventListener('click', enableAudio);
  $('listener-toggle-btn').addEventListener('click', () => {
    if (!muted && io?.state === 'running') {
      muted = true;
      stopPlayback();
      update();
    } else enableAudio();
  });
  $('chat-form').addEventListener('submit', event => {
    event.preventDefault();
    const text = $('chat-input').value.trim();
    if (!text || pendingChat) return;
    pendingChat = send({ type: 'chat', text });
  });

  function resize() {
    canvas.width = canvas.clientWidth * devicePixelRatio;
    canvas.height = canvas.clientHeight * devicePixelRatio;
  }
  function draw() {
    const { width, height } = canvas;
    paint.clearRect(0, 0, width, height);
    let peak = 0;
    if (live && analyser && !muted && !admin) {
      analyser.getByteTimeDomainData(wave);
      for (let i = 0; i < 44; i++) {
        const amp = Math.abs(wave[Math.floor(i * wave.length / 44)] - 128) / 128;
        peak = Math.max(peak, amp);
        const h = Math.max(3, height * amp);
        paint.fillStyle = '#34d399';
        paint.fillRect(i * width / 44, (height - h) / 2, width / 76, h);
      }
    }
    $('level-meter-bar').style.width = Math.min(100, peak * 220) + '%';
    requestAnimationFrame(draw);
  }
  window.addEventListener('resize', resize);
  window.addEventListener('pagehide', () => {
    clearTimeout(reconnectTimer);
    if (ws) {
      ws.onclose = null;
      ws.close();
    }
    clearInterval(heartbeat);
    waitingForState = true;
    admin = live = pendingChat = pendingLogin = false;
    $('guest-count-label').textContent = '–';
    show('admin-login-popover', false);
    stopMic(false);
    stopPlayback();
  });
  window.addEventListener('pageshow', event => { if (event.persisted) connect(); });
  resize();
  draw();
  update();
  connect();
})();
