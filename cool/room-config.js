// Same-origin Vercel WebSocket endpoint. The password stays on the server.
window.LIVEVOICE_RELAY_URL = location.host
  ? (location.protocol === 'https:' ? 'wss:' : 'ws:') + '//' + location.host + '/api/livevoice'
  : '';
