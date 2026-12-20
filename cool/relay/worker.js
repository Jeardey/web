const MAX_CLIENTS = 60;
const MAX_PER_IP = 8;
const AUDIO_BYTES = 4800; // 100 ms of mono 24 kHz signed 16-bit PCM
const enc = new TextEncoder();

export default {
  async fetch(request, env) {
    if (new URL(request.url).pathname !== '/room') return new Response('Not found', { status: 404 });
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      return new Response('WebSocket required', { status: 426 });
    }
    const allowed = env.ROOM_ORIGINS.split(',').map(origin => origin.trim());
    if (!allowed.includes(request.headers.get('Origin'))) {
      return new Response('Origin not allowed', { status: 403 });
    }
    return env.ROOM.get(env.ROOM.idFromName('main')).fetch(request);
  }
};

export class LiveVoiceRoom {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
  }

  fetch(request) {
    const sockets = this.ctx.getWebSockets();
    const ip = request.headers.get('CF-Connecting-IP') || '';
    if (sockets.length >= MAX_CLIENTS ||
        (ip && sockets.filter(s => s.deserializeAttachment()?.ip === ip).length >= MAX_PER_IP)) {
      return new Response('Room connection limit reached', { status: 429 });
    }
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server);
    this.ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
    server.serializeAttachment({ ip, name: 'Guest ' + crypto.randomUUID().slice(0, 6), admin: false,
      live: false, failures: 0, lastChat: 0, window: 0, frames: 0, controls: 0 });
    this.send(server, { type: 'role', admin: false });
    this.state();
    return new Response(null, { status: 101, webSocket: client });
  }

  send(socket, value) {
    try { socket.send(value instanceof ArrayBuffer ? value : JSON.stringify(value)); }
    catch { /* a closing socket will be removed by its close handler */ }
  }

  state(except) {
    const sockets = this.ctx.getWebSockets().filter(s => s !== except);
    const roles = sockets.map(s => s.deserializeAttachment());
    const state = { type: 'state', guests: roles.filter(r => !r?.admin).length,
      live: roles.some(r => r?.live) };
    for (const socket of sockets) this.send(socket, state);
  }

  async webSocketMessage(socket, message) {
    const role = socket.deserializeAttachment();
    if (!role) return;
    const now = Date.now();
    const tick = Math.floor(now / 1000);
    if (role.window !== tick) {
      role.window = tick;
      role.frames = role.controls = 0;
    }
    if (typeof message !== 'string') {
      if (!role.admin || !role.live || message.byteLength !== AUDIO_BYTES || ++role.frames > 16) return;
      socket.serializeAttachment(role);
      for (const guest of this.ctx.getWebSockets()) {
        if (guest !== socket && !guest.deserializeAttachment()?.admin) this.send(guest, message);
      }
      return;
    }
    if (++role.controls > 12 || message.length > 3000) {
      socket.close(1008, 'Too many or oversized messages');
      return;
    }
    socket.serializeAttachment(role);
    let data;
    try { data = JSON.parse(message); } catch { return; }
    if (!data || typeof data !== 'object') return;
    switch (data.type) {
      case 'login': {
        if (role.admin || role.failures >= 5 || typeof data.password !== 'string' || data.password.length > 256) return;
        role.failures++;
        socket.serializeAttachment(role);
        // Read the new attachment after the async comparison; never overwrite a newer role.
        const secret = this.env.ROOM_ADMIN_PASSWORD;
        const ok = secret && secret.length >= 32 && await matchingSecret(data.password, secret);
        const current = socket.deserializeAttachment();
        if (socket.readyState !== WebSocket.OPEN || !current || current.admin) return;
        if (!ok) {
          this.send(socket, { type: 'error', action: 'login', message: secret?.length >= 32 ?
            'Incorrect room password.' : 'Admin login is not configured.' });
          if (current.failures >= 5) socket.close(1008, 'Too many login attempts');
          return;
        }
        if (this.ctx.getWebSockets().some(s => s.deserializeAttachment()?.admin)) {
          this.send(socket, { type: 'error', action: 'login', message: 'An admin is already connected.' });
          return;
        }
        current.admin = true;
        current.failures = 0;
        socket.serializeAttachment(current);
        this.send(socket, { type: 'role', admin: true });
        this.state();
        break;
      }
      case 'logout':
        if (!role.admin) return;
        role.admin = role.live = false;
        socket.serializeAttachment(role);
        this.send(socket, { type: 'role', admin: false });
        this.state();
        break;
      case 'live':
        if (!role.admin || typeof data.on !== 'boolean') return;
        role.live = data.on;
        socket.serializeAttachment(role);
        this.state();
        break;
      case 'chat': {
        if (typeof data.text !== 'string' || data.text.length > 400) return;
        const body = data.text.trim();
        if (!body) return;
        if (now - role.lastChat < 1500) {
          this.send(socket, { type: 'error', message: 'Wait a moment before sending another message.' });
          return;
        }
        role.lastChat = now;
        socket.serializeAttachment(role);
        const chat = { type: 'chat', sender: role.admin ? 'Admin' : role.name, text: body, admin: role.admin };
        for (const s of this.ctx.getWebSockets()) this.send(s, chat);
        this.send(socket, { type: 'sent', text: body });
        break;
      }
    }
  }

  webSocketClose(socket, code, reason) {
    try { socket.close(code === 1006 ? 1000 : code, reason); } catch { /* already closed */ }
    this.state(socket);
  }

  webSocketError(socket) {
    try { socket.close(1011, 'Room connection lost'); } catch { /* already closed */ }
    this.state(socket);
  }
}

async function matchingSecret(candidate, secret) {
  const values = await Promise.all([candidate, secret].map(value => crypto.subtle.digest('SHA-256', enc.encode(value))));
  return crypto.subtle.timingSafeEqual(...values);
}
