import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import { createServer } from 'node:http';
import Redis from 'ioredis';
import { WebSocket, WebSocketServer } from 'ws';

export const config = { maxDuration: 300 };
const path = '/api/livevoice';
const scope = process.env.VERCEL_ENV === 'preview' ? (process.env.VERCEL_URL ?? 'preview') : 'main';
const base = 'livevoice:{' + scope + '}:';
const memberKey = base + 'members';
const adminKey = base + 'admin';
const liveKey = base + 'live';
const topic = base + 'events';
const lease = 35000;
const roomMax = 60;
const perIpMax = 8;
const chunkBytes = 4800;
const password = process.env.ROOM_ADMIN_PASSWORD ?? '';
const redisUrl = process.env.LIVEVOICE_REDIS_URL ?? '';
// Local loopback tests can use plain Redis; hosted traffic must use TLS.
const configured = (process.env.VERCEL ? redisUrl.startsWith('rediss://') : !!redisUrl) &&
  password.length >= 32;

// Log configuration categories only, never secrets or connection URLs.
if (process.env.VERCEL && !configured) {
  const reason = !redisUrl ? 'missing Redis URL' : !redisUrl.startsWith('rediss://') ?
    'Redis URL does not use TLS' : !password ? 'missing admin password' : 'admin password must be at least 32 characters';
  console.warn('[LiveVoice] Unavailable:', reason);
}
let redisWarning = false;
const sha = value => createHash('sha256').update(value).digest();
const allowed = new Set((process.env.LIVEVOICE_ORIGINS ??
  'https://jeardey.me,https://www.jeardey.me,https://web-roan-six-28.vercel.app').split(',').map(s => s.trim()));
if (process.env.VERCEL_URL) allowed.add('https://' + process.env.VERCEL_URL);

// Redis uses its own clock for connection leases across function instances.
const pulse = `
local t=redis.call('TIME')
local now=t[1]*1000+math.floor(t[2]/1000)
local expires=now+tonumber(ARGV[2])
local mode=ARGV[3]
redis.call('ZREMRANGEBYSCORE',KEYS[1],'-inf',now)
redis.call('ZREMRANGEBYSCORE',KEYS[2],'-inf',now)
if mode=='join' then
 if redis.call('ZCARD',KEYS[1])>=tonumber(ARGV[4]) or redis.call('ZCARD',KEYS[2])>=tonumber(ARGV[5]) then return 0 end
elseif not redis.call('ZSCORE',KEYS[1],ARGV[1]) then return 0 end
redis.call('ZADD',KEYS[1],expires,ARGV[1])
redis.call('ZADD',KEYS[2],expires,ARGV[1])
redis.call('PEXPIRE',KEYS[1],ARGV[2])
redis.call('PEXPIRE',KEYS[2],ARGV[2])
if redis.call('GET',KEYS[3])==ARGV[1] then
 redis.call('PEXPIRE',KEYS[3],ARGV[2])
 if redis.call('GET',KEYS[4])==ARGV[1] then redis.call('PEXPIRE',KEYS[4],ARGV[2]) end
end
return 1
`;
const snapshot = `
local t=redis.call('TIME')
local now=t[1]*1000+math.floor(t[2]/1000)
local count=redis.call('ZCOUNT',KEYS[1],'('..now,'+inf')
local owner=redis.call('GET',KEYS[2])
local admin=owner and redis.call('ZSCORE',KEYS[1],owner)
if admin and tonumber(admin)>now then
  return {math.max(0,count-1),redis.call('GET',KEYS[3])==owner and 1 or 0}
end
return {count,0}
`;
const setLive = `
if redis.call('GET',KEYS[1])~=ARGV[1] then return 0 end
if ARGV[2]=='1' then redis.call('SET',KEYS[2],ARGV[1],'PX',ARGV[3])
else redis.call('DEL',KEYS[2]) end
return 1
`;
const release = `
if redis.call('GET',KEYS[1])==ARGV[1] then redis.call('DEL',KEYS[1],KEYS[2]) end
return 1
`;
const failures = `
local n=redis.call('INCR',KEYS[1])
if n==1 then redis.call('EXPIRE',KEYS[1],60) end
return n
`;

const server = createServer((req, res) => {
  const match = req.url?.split('?')[0] === path;
  const ready = configured && db?.status === 'ready' && subscribed;
  res.writeHead(!match ? 404 : ready ? 426 : 503, { 'Cache-Control': 'no-store' }).end();
});
const sockets = new WebSocketServer({ noServer: true, maxPayload: chunkBytes, perMessageDeflate: false });
let db, subscriber, setup, subscribed = false;
let state = { type: 'state', guests: 0, live: false };
let refreshing, again = false;
const clients = new Map();

function send(ws, value) {
  if (ws.readyState === WebSocket.OPEN && ws.bufferedAmount < 128000) {
    ws.send(Buffer.isBuffer(value) ? value : JSON.stringify(value), () => {});
  }
}

async function refresh() {
  if (refreshing) { again = true; return refreshing; }
  refreshing = (async () => {
    do {
      again = false;
      const [guests, live] = await db.eval(snapshot, 3, memberKey, adminKey, liveKey);
      if (state.guests !== guests || state.live !== !!live) {
        state = { type: 'state', guests, live: !!live };
        for (const ws of clients.keys()) send(ws, state);
      }
    } while (again);
  })();
  try { await refreshing; } finally { refreshing = null; }
}

function fail(ws) { if (ws.readyState === WebSocket.OPEN) ws.close(1011, 'Room service temporarily unavailable'); }

async function connectRedis() {
  if (!setup) {
    const options = { lazyConnect: true, enableOfflineQueue: false, connectTimeout: 2500,
      commandTimeout: 2500, maxRetriesPerRequest: 1 };
    db = new Redis(redisUrl, options);
    subscriber = new Redis(redisUrl, options);
    db.on('error', () => {});
    subscriber.on('error', () => {});
    subscriber.on('close', () => {
      subscribed = false;
      for (const ws of clients.keys()) fail(ws);
    });
    subscriber.on('ready', () => {
      subscriber.subscribe(topic).then(() => { subscribed = true; }).catch(() => {});
    });
    subscriber.on('message', (channel, payload) => {
      if (channel !== topic) return;
      if (payload === 's') return void refresh().catch(() => clients.forEach((_, ws) => fail(ws)));
      if (payload.startsWith('a:')) {
        const bytes = Buffer.from(payload.slice(2), 'base64');
        if (bytes.length !== chunkBytes) return;
        for (const [ws, client] of clients) if (!client.admin) send(ws, bytes);
      } else {
        try {
          const chat = JSON.parse(payload);
          if (chat.type === 'chat') for (const ws of clients.keys()) send(ws, chat);
        } catch { /* ignore unrelated data */ }
      }
    });
    setup = Promise.all([db.connect(), subscriber.connect()])
      .then(() => subscriber.subscribe(topic)).then(() => { subscribed = true; })
      .catch(error => {
        subscriber.disconnect();
        db.disconnect();
        setup = null;
        throw error;
      });
  }
  await setup;
  if (!subscribed || db.status !== 'ready') throw new Error('Redis unavailable');
}

const keep = (r, mode) => db.eval(pulse, 4, memberKey, r.ipKey, adminKey, liveKey,
  r.id, lease, mode, roomMax, perIpMax);
const signal = () => db.publish(topic, 's');
const releaseAdmin = r => db.eval(release, 2, adminKey, liveKey, r.id);

server.on('upgrade', async (req, stream, head) => {
  const reject = (code, text) => { if (!stream.destroyed) stream.end('HTTP/1.1 ' + code + ' ' + text +
    '\r\nConnection: close\r\nContent-Length: 0\r\n\r\n'); };
  stream.on('error', () => {});
  if (req.url?.split('?')[0] !== path) return reject(404, 'Not Found');
  if (!allowed.has(req.headers.origin)) return reject(403, 'Forbidden');
  if (!configured) return reject(503, 'Service Unavailable');
  const id = randomUUID();
  const ip = process.env.VERCEL ? req.headers['x-vercel-forwarded-for'] : req.socket.remoteAddress;
  const ipHash = sha(String(ip ?? 'unknown').split(',')[0].trim()).toString('hex');
  const r = { id, ipKey: base + 'ip:' + ipHash, attempts: base + 'login:' + ipHash, admin: false,
    live: false, lastChat: 0, window: 0, audio: 0, controls: 0, pending: 0, joined: false };
  try {
    await connectRedis();
    sockets.handleUpgrade(req, stream, head, ws => { void join(ws, r); });
  } catch {
    if (!redisWarning) {
      redisWarning = true;
      console.warn('[LiveVoice] Could not initialize the Redis connection or WebSocket.');
    }
    reject(503, 'Service Unavailable');
  }
});

async function join(ws, r) {
  ws.on('error', () => {});
  ws.once('close', () => {
    clients.delete(ws);
    if (r.joined) void leave(r).catch(() => {});
  });
  try {
    if (!await keep(r, 'join')) return ws.close(1013, 'Room connection limit reached');
    r.joined = true;
    if (ws.readyState !== WebSocket.OPEN) return await leave(r);
    clients.set(ws, r);
    let control = Promise.resolve();
    ws.on('message', (raw, binary) => {
      const tick = Math.floor(Date.now() / 1000);
      if (tick !== r.window) { r.window = tick; r.audio = r.controls = 0; }
      if (binary) {
        if (!r.admin || !r.live || raw.length !== chunkBytes || ++r.audio > 16 || r.pending >= 2) return;
        r.pending++;
        db.publish(topic, 'a:' + raw.toString('base64')).catch(() => fail(ws)).finally(() => r.pending--);
      } else {
        const data = raw.toString('utf8');
        if (++r.controls > 12 || data.length > 3000) return ws.close(1008, 'Message limit');
        if (data === 'ping') return sendPong(ws);
        control = control.then(() => ws.readyState === WebSocket.OPEN && handle(ws, r, data)).catch(() => fail(ws));
      }
    });
    send(ws, { type: 'role', admin: false });
    await refresh();
    send(ws, state);
    await signal();
  } catch { fail(ws); }
}

async function leave(r) {
  await releaseAdmin(r);
  await db.zrem(memberKey, r.id);
  await db.zrem(r.ipKey, r.id);
  await signal();
}

function sendPong(ws) {
  if (ws.readyState === WebSocket.OPEN && ws.bufferedAmount < 128000) ws.send('pong', () => {});
}

async function handle(ws, r, text) {
  let data;
  try { data = JSON.parse(text); } catch { return; }
  if (!data || typeof data !== 'object') return;
  if (data.type === 'login' && !r.admin && typeof data.password === 'string' && data.password.length <= 256) {
    const badCount = Number(await db.get(r.attempts) || 0);
    if (badCount >= 10) return send(ws, {type:'error', action:'login', message:'Too many attempts. Try again in a minute.'});
    if (!timingSafeEqual(sha(data.password), sha(password))) {
      await db.eval(failures, 1, r.attempts);
      return send(ws, { type: 'error', action: 'login', message: 'Incorrect room password.' });
    }
    const granted = await db.set(adminKey, r.id, 'PX', lease, 'NX');
    if (!granted) return send(ws, { type: 'error', action: 'login', message: 'An admin is already connected.' });
    if (ws.readyState !== WebSocket.OPEN) return await releaseAdmin(r);
    r.admin = true;
    send(ws, { type: 'role', admin: true });
    await signal();
  } else if (data.type === 'logout' && r.admin) {
    r.live = r.admin = false;
    await releaseAdmin(r);
    send(ws, { type: 'role', admin: false });
    await signal();
  } else if (data.type === 'live' && r.admin && typeof data.on === 'boolean') {
    if (!await db.eval(setLive, 2, adminKey, liveKey, r.id, data.on ? '1' : '0', lease)) return fail(ws);
    if (ws.readyState !== WebSocket.OPEN) return await releaseAdmin(r);
    r.live = data.on;
    await signal();
  } else if (data.type === 'chat' && typeof data.text === 'string' && data.text.length <= 400) {
    const body = data.text.trim();
    if (!body) return;
    if (Date.now() - r.lastChat < 1500) return send(ws, { type: 'error', message: 'Wait a moment before sending another message.' });
    r.lastChat = Date.now();
    await db.publish(topic, JSON.stringify({ type: 'chat', sender: r.admin ? 'Admin' : 'Guest ' + r.id.slice(0, 6), text: body, admin: r.admin }));
    send(ws, { type: 'sent', text: body });
  }
}

let ticking = false;
setInterval(async () => {
  if (ticking || !clients.size) return;
  ticking = true;
  try {
    await Promise.all([...clients].map(async ([ws, r]) => {
      if (ws.readyState === WebSocket.OPEN && !await keep(r, 'pulse')) fail(ws);
    }));
    await refresh();
  } catch { clients.forEach((_, ws) => fail(ws)); }
  finally { ticking = false; }
}, 12000).unref();

export default server;
