import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Effect from "effect/Effect";
import { HttpServerRequest } from "effect/http/HttpServerRequest";
import * as HttpServerResponse from "effect/http/HttpServerResponse";
import NoteLikes, { normalizeVoterId } from "./note-likes.ts";
import Presence from "./presence.ts";

const SLUG_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9/_-]{0,199}$/;

const isTailscaleIpv4 = (hostname: string): boolean => {
  const parts = hostname.split(".").map(Number);
  if (
    parts.length !== 4 ||
    parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)
  ) {
    return false;
  }
  // Tailscale assigns addresses from the 100.64.0.0/10 shared address space.
  return parts[0] === 100 && parts[1]! >= 64 && parts[1]! <= 127;
};

const isAllowedOrigin = (origin: string | undefined): boolean => {
  if (origin === undefined || origin === "") return true;
  try {
    const { protocol, hostname } = new URL(origin);
    if (protocol !== "https:" && protocol !== "http:") return false;
    if (hostname === "chiubaca.com" || hostname.endsWith(".chiubaca.com")) return true;
    if (hostname === "localhost" || hostname === "127.0.0.1" || hostname === "[::1]") return true;
    if (isTailscaleIpv4(hostname)) return true;
    if (hostname.endsWith(".ts.net") || hostname.endsWith(".workers.dev")) return true;
    return false;
  } catch {
    return false;
  }
};

const parseSlug = (raw: string): string | undefined => {
  let decoded: string;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    return undefined;
  }
  const slug = decoded.replace(/^\/+|\/+$/g, "");
  return SLUG_PATTERN.test(slug) ? slug : undefined;
};

const json = (
  body: unknown,
  init?: { status?: number; headers?: Record<string, string> },
): HttpServerResponse.HttpServerResponse =>
  HttpServerResponse.text(JSON.stringify(body), {
    status: init?.status ?? 200,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      ...init?.headers,
    },
  });

const corsHeaders = {
  "access-control-allow-origin": "*",
};

/**
 * Realtime presence, chat, and permanent-note likes worker for chiubaca.com.
 *
 * GET  /ws/<slug>       — WebSocket upgrade routed to the Presence Durable Object for that blog.
 * GET  /presence/<slug> — JSON snapshot of readers currently in the room.
 * GET  /likes/<slug>    — Durable like count (+ whether the optional voter has liked it).
 * POST /likes/<slug>    — Toggle a voter's like in NoteLikes and broadcast the new count.
 * GET  /                — small service description / health check.
 */
export default Cloudflare.Worker(
  "LiveViewers",
  {
    main: import.meta.url,
    domain: "live-viewers.chiubaca.com",
    compatibility: {
      date: "2026-05-06",
    },
    dev: {
      host: "0.0.0.0",
      port: 1337,
    },
  },
  Effect.gen(function* () {
    const presence = yield* Presence;
    const noteLikes = yield* NoteLikes;

    return {
      fetch: Effect.gen(function* () {
        const request = yield* HttpServerRequest;
        const url = new URL(request.url, "http://live-viewers.internal");

        if (request.method === "OPTIONS") {
          return HttpServerResponse.empty({
            status: 204,
            headers: {
              ...corsHeaders,
              "access-control-allow-methods": "GET, POST, OPTIONS",
              "access-control-allow-headers": "content-type, x-voter-id",
              "access-control-max-age": "86400",
            },
          });
        }

        if (url.pathname === "/" || url.pathname === "/health") {
          return json({ service: "live-viewers", status: "ok" });
        }

        if (url.pathname.startsWith("/ws/")) {
          if (request.method !== "GET") {
            return json({ error: "Method not allowed" }, { status: 405 });
          }
          if (!isAllowedOrigin(request.headers.origin)) {
            return json({ error: "Origin not allowed" }, { status: 403 });
          }
          const slug = parseSlug(url.pathname.slice("/ws/".length));
          if (!slug) return json({ error: "Invalid blog slug" }, { status: 400 });

          const upgrade = request.headers["upgrade"] ?? request.headers.upgrade;
          if (typeof upgrade !== "string" || upgrade.toLowerCase() !== "websocket") {
            return json({ error: "Expected Upgrade: websocket" }, { status: 426 });
          }

          return yield* presence.getByName(slug).fetch(request);
        }

        if (url.pathname.startsWith("/presence/")) {
          if (request.method !== "GET") {
            return json({ error: "Method not allowed" }, { status: 405 });
          }
          if (!isAllowedOrigin(request.headers.origin)) {
            return json({ error: "Origin not allowed" }, { status: 403 });
          }
          const slug = parseSlug(url.pathname.slice("/presence/".length));
          if (!slug) return json({ error: "Invalid blog slug" }, { status: 400 });

          const snapshot = yield* presence.getByName(slug).getPresenceForSlug(slug);
          return json(snapshot, {
            headers: corsHeaders,
          });
        }

        if (url.pathname.startsWith("/likes/")) {
          if (!isAllowedOrigin(request.headers.origin)) {
            return json({ error: "Origin not allowed" }, { status: 403, headers: corsHeaders });
          }
          const slug = parseSlug(url.pathname.slice("/likes/".length));
          if (!slug) {
            return json({ error: "Invalid blog slug" }, { status: 400, headers: corsHeaders });
          }

          if (request.method === "GET") {
            const rawVoter =
              url.searchParams.get("voter") ?? request.headers["x-voter-id"] ?? undefined;
            const voterId = normalizeVoterId(rawVoter);
            const state = yield* noteLikes.getByName(slug).getLikes(voterId);
            return json({ slug, ...state }, { headers: corsHeaders });
          }

          if (request.method === "POST") {
            const body = yield* request.json.pipe(Effect.catch(() => Effect.succeed(undefined)));
            const bodyVoter =
              typeof body === "object" && body !== null && "voterId" in body
                ? (body as { voterId?: unknown }).voterId
                : undefined;
            const voterId = normalizeVoterId(
              bodyVoter ?? url.searchParams.get("voter") ?? request.headers["x-voter-id"],
            );
            if (!voterId) {
              return json({ error: "Invalid voterId" }, { status: 400, headers: corsHeaders });
            }

            const state = yield* noteLikes.getByName(slug).toggleLike(voterId);
            yield* presence.getByName(slug).broadcastLikes(state.count).pipe(Effect.ignore);
            return json({ slug, ...state }, { headers: corsHeaders });
          }

          return json({ error: "Method not allowed" }, { status: 405, headers: corsHeaders });
        }

        return json({ error: "Not found" }, { status: 404 });
      }),
    };
  }),
);
