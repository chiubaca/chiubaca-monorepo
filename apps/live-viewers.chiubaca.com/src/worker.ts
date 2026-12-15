import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Effect from "effect/Effect";
import { HttpServerRequest } from "effect/http/HttpServerRequest";
import * as HttpServerResponse from "effect/http/HttpServerResponse";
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

/**
 * Realtime presence + chat worker for chiubaca.com blog posts.
 *
 * GET /ws/<slug>       — WebSocket upgrade routed to the Presence Durable Object for that blog.
 * GET /presence/<slug> — JSON snapshot of readers currently in the room.
 * GET /                — small service description / health check.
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

    return {
      fetch: Effect.gen(function* () {
        const request = yield* HttpServerRequest;
        const url = new URL(request.url, "http://live-viewers.internal");

        if (request.method === "OPTIONS") {
          return HttpServerResponse.empty({
            status: 204,
            headers: {
              "access-control-allow-origin": "*",
              "access-control-allow-methods": "GET, OPTIONS",
              "access-control-allow-headers": "content-type",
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
            headers: { "access-control-allow-origin": "*" },
          });
        }

        return json({ error: "Not found" }, { status: 404 });
      }),
    };
  }),
);
