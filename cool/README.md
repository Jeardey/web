# LiveVoice Room

The static website stays on jeardey.me. A Cloudflare Worker and one Durable Object
relay live audio, presence and chat between browsers. No chat history or audio is
stored by the room. One admin can broadcast and anyone on the site can listen and
chat. Guests never grant microphone permission. They may need to tap Enable Audio.

## Deploy the relay

1. From this repository's root, run `npx wrangler login` if needed.
2. Run `npx wrangler secret put ROOM_ADMIN_PASSWORD --config cool/relay/wrangler.toml`.
   Confirm creation of the Worker if Wrangler asks. Paste a **new, random password
   at least 32 characters long** into Wrangler's secret prompt. Never commit it.
3. Run `npx wrangler deploy --config cool/relay/wrangler.toml`. Once it prints the
   Worker URL, put its `wss://…/room` URL in `cool/room-config.js` and deploy the
   frontend normally. Production allows `https://jeardey.me` and
   `https://www.jeardey.me`. Add exact origins to `ROOM_ORIGINS` for other
   trusted deployments; avoid wildcard origins.
4. Open the public page on two devices. Sign in and start the mic on one; enable
   audio on the other. Check audio, chat in both directions, and stop/logout.

A disconnected admin must log in again and explicitly restart their mic.
Room caps: 60 connections overall, 8 per source IP, and one chat message per 1.5
seconds per connection. Audio is 24 kHz mono PCM (48 KB/s per listener), so
treat this as a small-room deployment, not a large streaming service. Review
Cloudflare quotas for the account before an event. Anyone with the page can hear
the broadcast, so do not use it to share private audio.

## Local development

Serve the repository root at `http://127.0.0.1:8000` and leave the relay URL in
`room-config.js` blank. Put a **test-only** `ROOM_ADMIN_PASSWORD` in the ignored
`cool/relay/.dev.vars`, then run:

```sh
npx wrangler dev --config cool/relay/wrangler.toml --ip 127.0.0.1 --port 8787 --var ROOM_ORIGINS:http://127.0.0.1:8000
```

Open `http://127.0.0.1:8000/cool/` in separate browser contexts. Keep the local
relay bound to loopback. To regenerate the checked-in CSS after changing markup:

```sh
npx tailwindcss@3.4.17 --input cool/tailwind.css --output cool/room.css --content "cool/index.html,cool/room.js" --minify
```
