# live-viewers.chiubaca.com

Alchemy + Effect TS infrastructure for the blog's live reader tracker and chat.

## Architecture

- **Presence Durable Object** (`src/presence.ts`): one instance per blog slug, addressed with `getByName(slug)`.
  - Accepts hibernatable WebSockets via `Cloudflare.upgrade()`.
  - Tracks connected readers from socket attachments (survives hibernation; no storage required).
  - Broadcasts a `presence` message whenever a reader joins or leaves.
  - Relays live `chat` messages and `likes` count updates between readers in the same blog room.
- **NoteLikes Durable Object** (`src/note-likes.ts`): one SQLite-backed instance per permanent note slug, addressed with `getByName(slug)`.
  - Persists one toggleable like per anonymous `voterId` in SQLite (`likes` table).
  - Kept separate from `Presence` so ephemeral presence/chat never owns durable user data.
- **Doodlepad Durable Object** (`src/doodlepad.ts`): SQLite-backed + hibernatable WebSocket collaborative drawing board (`getByName("main")`).
  - Persists stamped guest doodles (`doodles` table) with rough stroke data, colour, and verified Google/GitHub author stamp.
  - Broadcasts live guest counts (`presence`) and newly stamped doodles (`doodle`) to all connected visitors.
- **LiveViewers Worker** (`src/worker.ts`): routes requests to `Presence`, `NoteLikes`, and `Doodlepad`, and handles Google / GitHub OAuth (`src/oauth.ts`).
  - `GET /ws/<slug>` — WebSocket upgrade (used by the Astro island on chiubaca.com).
  - `GET /presence/<slug>` — JSON snapshot: `{ slug, readers: [{ id, name }] }`.
  - `GET /likes/<slug>?voter=<voterId>` — durable like state: `{ slug, count, liked }`.
  - `POST /likes/<slug>` — body `{ voterId }`; toggles the voter's like, broadcasts the new count to `Presence`, and returns `{ slug, count, liked }`.
  - `GET /doodlepad/ws` — WebSocket upgrade for live board presence and new doodles.
  - `GET /doodlepad/doodles` — JSON snapshot: `{ liveCount, doodles }`.
  - `POST /doodlepad/doodles` — Saves a stamped doodle (requires signed `doodlepad_session` cookie).
  - `GET /doodlepad/auth/me` — Returns `{ user: { author, provider } | null }`.
  - `GET /doodlepad/auth/google` & `GET /doodlepad/auth/github` — Starts the OAuth popup flow.
  - `GET /doodlepad/auth/google/callback` & `GET /doodlepad/auth/github/callback` — Completes OAuth and sets the signed `HttpOnly` session cookie.
  - `POST /doodlepad/auth/logout` — Clears the session cookie.
  - `GET /` — health check.

### Doodlepad OAuth environment variables

Configure these secrets on the Worker for production Google and GitHub sign-in:

- `DOODLEPAD_SESSION_SECRET` — random 32+ byte secret used to sign OAuth state & session cookies
- `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` — callback URL: `https://live-viewers.chiubaca.com/doodlepad/auth/google/callback`
- `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` — callback URL: `https://live-viewers.chiubaca.com/doodlepad/auth/github/callback`
- `DOODLEPAD_DEV_AUTH=1` — optional local-dev shortcut to simulate Google/GitHub sign-in without OAuth credentials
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
- `{ type: "likes", count }`
- `{ type: "pong" }`

Client → server messages:

- `{ type: "chat", text }` (max 400 characters)
- `{ type: "ping" }`

Chat is live-only and in-the-moment: messages are not persisted and are delivered to readers connected to the same blog at the same time.
