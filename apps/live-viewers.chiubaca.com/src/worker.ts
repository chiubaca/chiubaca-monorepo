import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Config from "effect/Config";
import * as Effect from "effect/Effect";
import * as Redacted from "effect/Redacted";
import { HttpServerRequest } from "effect/http/HttpServerRequest";
import * as HttpServerResponse from "effect/http/HttpServerResponse";
import Doodlepad, { type AuthProvider, validateDoodlePayload } from "./doodlepad.ts";
import NoteLikes, { normalizeVoterId } from "./note-likes.ts";
import {
  STATE_COOKIE,
  buildCookie,
  clearSessionCookie,
  createSessionCookie,
  exchangeOAuthCode,
  parseCookies,
  popupCompletionHtml,
  readSessionUser,
  startOAuthFlow,
  verifyPayload,
  type OAuthEnvConfig,
  type OAuthStatePayload,
} from "./oauth.ts";
import Presence from "./presence.ts";

const SLUG_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9/_-]{0,199}$/;
const DOODLEPAD_ROOM = "main";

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

const html = (
  body: string,
  init?: { status?: number; headers?: Record<string, string> },
): HttpServerResponse.HttpServerResponse =>
  HttpServerResponse.text(body, {
    status: init?.status ?? 200,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      ...init?.headers,
    },
  });

const corsHeaders = {
  "access-control-allow-origin": "*",
};

const credentialedCorsHeaders = (origin: string | undefined): Record<string, string> => {
  if (origin && isAllowedOrigin(origin)) {
    return {
      "access-control-allow-origin": origin,
      "access-control-allow-credentials": "true",
      vary: "Origin",
    };
  }
  return {};
};

const readOptionalConfig = (key: string): Effect.Effect<string | undefined> =>
  Config.String(key).pipe(
    Effect.map((value: string) => {
      const trimmed = value.trim();
      return trimmed.length > 0 ? trimmed : undefined;
    }),
    Effect.catch(() => Effect.succeed(undefined)),
  );

const loadOAuthConfig: Effect.Effect<OAuthEnvConfig> = Effect.gen(function* () {
  const [
    sessionSecret,
    googleClientId,
    googleClientSecret,
    githubClientId,
    githubClientSecret,
    devAuth,
  ] = yield* Effect.all([
    readOptionalConfig("DOODLEPAD_SESSION_SECRET"),
    readOptionalConfig("GOOGLE_CLIENT_ID"),
    readOptionalConfig("GOOGLE_CLIENT_SECRET"),
    readOptionalConfig("GITHUB_CLIENT_ID"),
    readOptionalConfig("GITHUB_CLIENT_SECRET"),
    readOptionalConfig("DOODLEPAD_DEV_AUTH"),
  ]);

  return {
    // Fallback secret is strictly for local dev when DOODLEPAD_SESSION_SECRET is unset.
    sessionSecret: sessionSecret ?? "chiubaca-doodlepad-local-dev-secret-change-me",
    googleClientId,
    googleClientSecret,
    githubClientId,
    githubClientSecret,
    devAuth: devAuth === "1" || devAuth === "true",
  };
});

const requestOrigin = (request: HttpServerRequest): string => {
  const proto = request.headers["x-forwarded-proto"];
  const host = request.headers["x-forwarded-host"] ?? request.headers.host;
  if (host) {
    const scheme =
      proto === "https" ||
      (!proto && !host.startsWith("localhost") && !host.startsWith("127.0.0.1"))
        ? "https"
        : "http";
    return `${scheme}://${host}`;
  }
  return "https://live-viewers.chiubaca.com";
};

const isSecureRequest = (request: HttpServerRequest): boolean =>
  requestOrigin(request).startsWith("https://");

const parseProvider = (value: string): AuthProvider | undefined =>
  value === "google" || value === "github" ? value : undefined;

/**
 * Realtime presence, chat, permanent-note likes, and Doodlepad worker for chiubaca.com.
 *
 * GET  /ws/<slug>                     — WebSocket upgrade for blog Presence DO.
 * GET  /presence/<slug>               — JSON snapshot of readers in the room.
 * GET  /likes/<slug>                  — Durable like count (+ optional voter state).
 * POST /likes/<slug>                  — Toggle a voter's like and broadcast the new count.
 * GET  /doodlepad/ws                  — WebSocket upgrade for the Doodlepad DO.
 * GET  /doodlepad/doodles             — JSON snapshot of stamped doodles + live count.
 * POST /doodlepad/doodles             — Save a stamped doodle (requires signed OAuth session).
 * GET  /doodlepad/auth/me             — Current signed-in guest identity (or null).
 * GET  /doodlepad/auth/:provider      — Start Google / GitHub OAuth flow.
 * GET  /doodlepad/auth/:provider/callback — Complete OAuth flow and set session cookie.
 * POST /doodlepad/auth/logout         — Clear session cookie.
 * GET  /                              — Service health check.
 */
export default Cloudflare.Worker(
  "LiveViewers",
  {
    main: import.meta.url,
    domain: "live-viewers.chiubaca.com",
    compatibility: {
      date: "2026-05-06",
    },
    env: {
      ...(process.env.DOODLEPAD_DEV_AUTH
        ? { DOODLEPAD_DEV_AUTH: process.env.DOODLEPAD_DEV_AUTH }
        : {}),
      ...(process.env.DOODLEPAD_SESSION_SECRET
        ? { DOODLEPAD_SESSION_SECRET: Redacted.make(process.env.DOODLEPAD_SESSION_SECRET) }
        : {}),
      ...(process.env.GOOGLE_CLIENT_ID ? { GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID } : {}),
      ...(process.env.GOOGLE_CLIENT_SECRET
        ? { GOOGLE_CLIENT_SECRET: Redacted.make(process.env.GOOGLE_CLIENT_SECRET) }
        : {}),
      ...(process.env.GITHUB_CLIENT_ID ? { GITHUB_CLIENT_ID: process.env.GITHUB_CLIENT_ID } : {}),
      ...(process.env.GITHUB_CLIENT_SECRET
        ? { GITHUB_CLIENT_SECRET: Redacted.make(process.env.GITHUB_CLIENT_SECRET) }
        : {}),
    },
    dev: {
      host: "0.0.0.0",
      port: 1337,
    },
  },
  Effect.gen(function* () {
    const presence = yield* Presence;
    const noteLikes = yield* NoteLikes;
    const doodlepad = yield* Doodlepad;

    return {
      fetch: Effect.gen(function* () {
        const request = yield* HttpServerRequest;
        const url = new URL(request.url, "http://live-viewers.internal");
        const origin = request.headers.origin;

        if (request.method === "OPTIONS") {
          const isDoodlepad = url.pathname.startsWith("/doodlepad/");
          return HttpServerResponse.empty({
            status: 204,
            headers: {
              ...(isDoodlepad ? credentialedCorsHeaders(origin) : corsHeaders),
              "access-control-allow-methods": "GET, POST, OPTIONS",
              "access-control-allow-headers": "content-type, x-voter-id",
              "access-control-max-age": "86400",
            },
          });
        }

        if (url.pathname === "/" || url.pathname === "/health") {
          return json({ service: "live-viewers", status: "ok" });
        }

        // ---- Doodlepad routes ----
        if (url.pathname === "/doodlepad/ws") {
          if (request.method !== "GET") {
            return json({ error: "Method not allowed" }, { status: 405 });
          }
          if (!isAllowedOrigin(origin)) {
            return json({ error: "Origin not allowed" }, { status: 403 });
          }
          const upgrade = request.headers["upgrade"] ?? request.headers.upgrade;
          if (typeof upgrade !== "string" || upgrade.toLowerCase() !== "websocket") {
            return json({ error: "Expected Upgrade: websocket" }, { status: 426 });
          }
          return yield* doodlepad.getByName(DOODLEPAD_ROOM).fetch(request);
        }

        if (url.pathname === "/doodlepad/doodles") {
          const headers = credentialedCorsHeaders(origin);
          if (!isAllowedOrigin(origin)) {
            return json({ error: "Origin not allowed" }, { status: 403, headers });
          }

          if (request.method === "GET") {
            const board = yield* doodlepad.getByName(DOODLEPAD_ROOM).getBoard();
            return json(board, { headers });
          }

          if (request.method === "POST") {
            const oauthConfig = yield* loadOAuthConfig;
            const user = yield* Effect.promise(() =>
              readSessionUser(request.headers.cookie, oauthConfig.sessionSecret),
            );
            if (!user) {
              return json(
                { error: "Sign in with Google or GitHub first" },
                { status: 401, headers },
              );
            }

            const body = yield* request.json.pipe(Effect.catch(() => Effect.succeed(undefined)));
            const validated = validateDoodlePayload(body, user.author, user.provider);
            if (!validated.ok) {
              return json({ error: validated.error }, { status: 400, headers });
            }

            const saved = yield* doodlepad.getByName(DOODLEPAD_ROOM).addDoodle(validated.value);
            return json({ doodle: saved }, { status: 201, headers });
          }

          return json({ error: "Method not allowed" }, { status: 405, headers });
        }

        if (url.pathname === "/doodlepad/auth/me") {
          const headers = credentialedCorsHeaders(origin);
          if (!isAllowedOrigin(origin)) {
            return json({ error: "Origin not allowed" }, { status: 403, headers });
          }
          if (request.method !== "GET") {
            return json({ error: "Method not allowed" }, { status: 405, headers });
          }
          const oauthConfig = yield* loadOAuthConfig;
          const user = yield* Effect.promise(() =>
            readSessionUser(request.headers.cookie, oauthConfig.sessionSecret),
          );
          return json({ user: user ?? null }, { headers });
        }

        if (url.pathname === "/doodlepad/auth/logout") {
          const headers = credentialedCorsHeaders(origin);
          if (!isAllowedOrigin(origin)) {
            return json({ error: "Origin not allowed" }, { status: 403, headers });
          }
          if (request.method !== "POST") {
            return json({ error: "Method not allowed" }, { status: 405, headers });
          }
          return json(
            { ok: true },
            {
              headers: {
                ...headers,
                "set-cookie": clearSessionCookie(isSecureRequest(request)),
              },
            },
          );
        }

        // Start OAuth: GET /doodlepad/auth/google | /doodlepad/auth/github
        const authStartMatch = /^\/doodlepad\/auth\/(google|github)$/.exec(url.pathname);
        if (authStartMatch) {
          if (request.method !== "GET") {
            return json({ error: "Method not allowed" }, { status: 405 });
          }
          const provider = parseProvider(authStartMatch[1]!)!;
          const rawReturnOrigin = url.searchParams.get("returnOrigin") ?? "https://chiubaca.com";
          const returnOrigin = isAllowedOrigin(rawReturnOrigin)
            ? rawReturnOrigin
            : "https://chiubaca.com";
          const oauthConfig = yield* loadOAuthConfig;
          const secure = isSecureRequest(request);

          // Local dev shortcut when DOODLEPAD_DEV_AUTH=1 and OAuth secrets aren't configured yet
          if (oauthConfig.devAuth) {
            const devUser = {
              author: provider === "github" ? "@localguest" : "Local Guest",
              provider,
            } as const;
            const sessionCookie = yield* Effect.promise(() =>
              createSessionCookie(devUser, oauthConfig.sessionSecret, secure),
            );
            return html(popupCompletionHtml({ ok: true, returnOrigin, user: devUser }), {
              headers: { "set-cookie": sessionCookie },
            });
          }

          const callbackUrl = `${requestOrigin(request)}/doodlepad/auth/${provider}/callback`;
          const started = yield* Effect.promise(() =>
            startOAuthFlow({
              provider,
              callbackUrl,
              returnOrigin,
              config: oauthConfig,
              secure,
            }),
          );

          if ("error" in started) {
            return html(popupCompletionHtml({ ok: false, returnOrigin, error: started.error }), {
              status: started.status,
            });
          }

          return HttpServerResponse.empty({
            status: 302,
            headers: {
              location: started.authorizeUrl,
              "set-cookie": started.stateCookie,
              "cache-control": "no-store",
            },
          });
        }

        // OAuth Callback: GET /doodlepad/auth/google/callback | /doodlepad/auth/github/callback
        const authCallbackMatch = /^\/doodlepad\/auth\/(google|github)\/callback$/.exec(
          url.pathname,
        );
        if (authCallbackMatch) {
          const provider = parseProvider(authCallbackMatch[1]!)!;
          const oauthConfig = yield* loadOAuthConfig;
          const secure = isSecureRequest(request);
          const cookies = parseCookies(request.headers.cookie);
          const savedState = yield* Effect.promise(() =>
            verifyPayload<OAuthStatePayload>(cookies[STATE_COOKIE], oauthConfig.sessionSecret),
          );

          const returnOrigin =
            savedState && isAllowedOrigin(savedState.returnOrigin)
              ? savedState.returnOrigin
              : "https://chiubaca.com";

          const clearState = buildCookie(STATE_COOKIE, "", { maxAgeSeconds: 0, secure });
          const code = url.searchParams.get("code");
          const stateParam = url.searchParams.get("state");

          if (
            !savedState ||
            savedState.provider !== provider ||
            !code ||
            stateParam !== savedState.state
          ) {
            return html(
              popupCompletionHtml({
                ok: false,
                returnOrigin,
                error: "Sign-in session expired or invalid state",
              }),
              { status: 400, headers: { "set-cookie": clearState } },
            );
          }

          const callbackUrl = `${requestOrigin(request)}/doodlepad/auth/${provider}/callback`;
          const exchanged = yield* Effect.promise(() =>
            exchangeOAuthCode({
              provider,
              code,
              verifier: savedState.verifier,
              callbackUrl,
              config: oauthConfig,
            }),
          );

          if ("error" in exchanged) {
            return html(popupCompletionHtml({ ok: false, returnOrigin, error: exchanged.error }), {
              status: 400,
              headers: { "set-cookie": clearState },
            });
          }

          const sessionCookie = yield* Effect.promise(() =>
            createSessionCookie(exchanged, oauthConfig.sessionSecret, secure),
          );

          return HttpServerResponse.text(
            popupCompletionHtml({ ok: true, returnOrigin, user: exchanged }),
            {
              status: 200,
              headers: {
                "content-type": "text/html; charset=utf-8",
                "cache-control": "no-store",
                "set-cookie": sessionCookie,
              },
            },
          );
        }

        // ---- Existing live-viewers routes ----
        if (url.pathname.startsWith("/ws/")) {
          if (request.method !== "GET") {
            return json({ error: "Method not allowed" }, { status: 405 });
          }
          if (!isAllowedOrigin(origin)) {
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
          if (!isAllowedOrigin(origin)) {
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
          if (!isAllowedOrigin(origin)) {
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
