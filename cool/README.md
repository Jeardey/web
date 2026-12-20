# LiveVoice Room

The site and its WebSocket endpoint (`/api/livevoice`) run on the same Vercel
project. Redis coordinates presence, the single admin, audio and chat across
Vercel Function instances. Audio and chat use transient Redis Pub/Sub, not a
stored history. Anybody on the page can listen and chat. Only the admin ever
grants microphone permission.

## Configure production

1. Ensure **Fluid compute** is enabled in the existing Vercel project. Connect
   a Redis instance that supports TLS Redis connections, Pub/Sub, and Lua
   scripts. Choose a region near the Vercel Function. Redis REST URLs or tokens
   alone will not work. Check your provider's quotas and costs.
2. Add **server-only** project environment variables to Production:
   - `LIVEVOICE_REDIS_URL` — the provider's private `rediss://…` connection URL.
   - `ROOM_ADMIN_PASSWORD` — a new, random password of at least 32 characters.
   - Optional `LIVEVOICE_ORIGINS` — comma-separated trusted HTTPS origins. The
     defaults cover both jeardey.me domains and the project's Vercel URL.
   Never commit these credentials or add a public environment prefix.
3. Deploy or redeploy. Open `/cool` and check for **Waiting for admin**. Then
   test login, audio, guest counts and chat from a second browser or device.
   Guests may need to tap **Enable Audio**. Mic audio is public while live.

The room is limited to 60 connections overall and eight per source IP. The
audio relay publishes ten messages/second while live and serves roughly 48 KB/s
per listener. This is for small broadcasts, not a public streaming platform.
When Vercel ends an invocation (up to five minutes for this function), guests
reconnect automatically. The admin has to log in and explicitly restart the mic.

## Test locally

Run `npm ci` and start a local Redis 7+ server. Then `npm run test:livevoice`
will start two separate relay processes against it and check cross-instance
presence, login, chat, audio transfer, late joins, and disconnect cleanup.
Use `LIVEVOICE_TEST_REDIS_URL` only with a dedicated test database if not using
the default local Redis. Test the actual page with `vercel dev` and local
environment variables; allow its exact localhost origin in `LIVEVOICE_ORIGINS`.

To regenerate the CSS after changing markup:
```sh
npx tailwindcss@3.4.17 --input cool/tailwind.css --output cool/room.css --content "cool/index.html,cool/room.js" --minify
```

The previous optional Cloudflare Worker is still in `cool/relay/`; the Vercel
route does not use it.
