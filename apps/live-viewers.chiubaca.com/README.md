# live-viewers.chiubaca.com

Alchemy + Effect TS infrastructure for the blog's live reader tracker and chat.

## Architecture

- **Presence Durable Object** (`src/presence.ts`): one instance per blog slug, addressed with `getByName(slug)`.
  - Accepts hibernatable WebSockets via `Cloudflare.upgrade()`.
  - Tracks connected readers from socket attachments (survives hibernation; no storage required).
  - Broadcasts a `presence` message whenever a reader joins or leaves.
  - Relays live `chat` messages between readers in the same blog room.
- **LiveViewers Worker** (`src/worker.ts`): routes requests to the matching `Presence` instance.
  - `GET /ws/<slug>` — WebSocket upgrade (used by the Astro island on chiubaca.com).
  - `GET /presence/<slug>` — JSON snapshot: `{ slug, readers: [{ id, name }] }`.
  - `GET /` — health check.
- **Alchemy Stack** (`alchemy.run.ts`): deploys the Worker with the custom domain `live-viewers.chiubaca.com` and Cloudflare state.

## Commands

```sh
pnpm install
pnpm --filter live-viewers.chiubaca.com dev      # alchemy dev (http://localhost:1337)
pnpm --filter live-viewers.chiubaca.com plan     # preview infrastructure changes
pnpm --filter live-viewers.chiubaca.com deploy   # deploy to Cloudflare
```

Alchemy reads Cloudflare credentials from your Alchemy profile (or `CLOUDFLARE_ACCOUNT_ID` + `CLOUDFLARE_API_TOKEN` in CI). The first deploy bootstraps the remote state store.

## WebSocket protocol

Connect to `wss://live-viewers.chiubaca.com/ws/<slug>?id=<readerId>&name=<optionalName>`.

Server → client messages:

- `{ type: "welcome", you: { id, name }, readers: [...] }`
- `{ type: "presence", readers: [...] }`
- `{ type: "chat", message: { id, readerId, name, text, sentAt } }`
- `{ type: "pong" }`

Client → server messages:

- `{ type: "chat", text }` (max 400 characters)
- `{ type: "ping" }`

Chat is live-only and in-the-moment: messages are not persisted and are delivered to readers connected to the same blog at the same time.
