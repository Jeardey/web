import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { WebSocket } from 'ws';

const secret = 'local-only-random-test-secret-never-use-in-prod';
const origin = 'http://127.0.0.1:8000';
const endpoint = '/api/livevoice';
const redis = process.env.LIVEVOICE_TEST_REDIS_URL ?? 'redis://127.0.0.1:6379';
const scope = 'test-' + randomUUID();

async function start(t) {
  const child = spawn(process.execPath, ['--input-type=module', '--eval',
    "import server from './api/livevoice.mjs'; server.listen(0,'127.0.0.1',() => console.log(server.address().port));"],
    { env: { ...process.env, LIVEVOICE_REDIS_URL: redis, ROOM_ADMIN_PASSWORD: secret,
      LIVEVOICE_ORIGINS: origin, VERCEL_ENV: 'preview', VERCEL_URL: scope }, stdio:['ignore','pipe','inherit'] });
  t.after(() => child.kill());
  const [chunk] = await once(child.stdout, 'data');
  return 'ws://127.0.0.1:' + Number(chunk.toString().trim()) + endpoint;
}

function wsClient(t, address) {
  const socket = new WebSocket(address, { origin });
  const queued = [];
  let waiter;
  socket.on('error', () => {});
  socket.on('message', (data, binary) => {
    const value = binary ? data : JSON.parse(data.toString());
    if (waiter?.predicate(value)) { const w = waiter; waiter = null; w.resolve(value); }
    else queued.push(value);
  });
  t.after(() => socket.terminate());
  return {
    socket, send: value => socket.send(Buffer.isBuffer(value) ? value : JSON.stringify(value)),
    clear: () => { queued.length = 0; },
    take(predicate) {
      const i = queued.findIndex(predicate);
      if (i !== -1) return Promise.resolve(queued.splice(i, 1)[0]);
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => { waiter = null; reject(new Error('Timed out waiting for expected event')); }, 6000);
        waiter = { predicate, resolve(value) { clearTimeout(timer); resolve(value); }};
      });
    }
  };
}

test('LiveVoice shares one room between separate relay processes', {timeout: 30000}, async t => {
  const [first, second] = await Promise.all([start(t), start(t)]);
  const a = wsClient(t, first);
  const b = wsClient(t, second);
  await Promise.all([a, b].map(c => c.take(v => v.type === 'state' && v.guests === 2)));
  a.send({type:'login',password:'incorrect'});
  await a.take(v => v.type === 'error' && v.action === 'login');
  a.send({type:'login',password:secret});
  await a.take(v => v.type === 'role' && v.admin);
  b.send({type:'login',password:secret});
  assert.match((await b.take(v=>v.type==='error')).message, /already connected/);
  b.send({type:'chat', text:'hello'});
  assert.match((await a.take(v=>v.type==='chat' && v.text==='hello')).sender, /^Guest /);
  a.send({type:'chat', text:'admin reply'});
  assert.equal((await b.take(v=>v.type==='chat' && v.text==='admin reply')).admin, true);
  a.send({type:'live',on:true});
  await b.take(v=>v.type==='state' && v.live);
  const pcm = Buffer.alloc(4800, 42);
  a.send(pcm);
  assert.deepEqual(await b.take(Buffer.isBuffer), pcm);
  const late = wsClient(t, second);
  await late.take(v=>v.type==='state' && v.live && v.guests===2);
  b.clear();
  a.socket.close();
  await b.take(v=>v.type==='state' && !v.live);
  b.send({type:'login',password:secret});
  await b.take(v=>v.type==='role' && v.admin);
  const rejected = new WebSocket(first, { origin: 'https://other.invalid' });
  assert.equal((await once(rejected, 'unexpected-response'))[1].statusCode, 403);
  rejected.on('error', () => {});
  rejected.terminate();
});
