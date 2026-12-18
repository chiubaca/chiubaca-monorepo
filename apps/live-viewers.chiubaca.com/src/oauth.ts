import type { AuthProvider } from "./doodlepad.ts";

export interface AuthUser {
  readonly author: string;
  readonly provider: AuthProvider;
}

export interface SessionPayload extends AuthUser {
  readonly exp: number;
}

export interface OAuthStatePayload {
  readonly provider: AuthProvider;
  readonly state: string;
  readonly verifier: string;
  readonly returnOrigin: string;
  readonly exp: number;
}

export interface OAuthEnvConfig {
  readonly sessionSecret: string;
  readonly googleClientId?: string;
  readonly googleClientSecret?: string;
  readonly githubClientId?: string;
  readonly githubClientSecret?: string;
  readonly devAuth?: boolean;
}

export const SESSION_COOKIE = "doodlepad_session";
export const STATE_COOKIE = "doodlepad_oauth_state";

const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const STATE_TTL_MS = 10 * 60 * 1000;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

const toBase64Url = (bytes: Uint8Array): string => {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
};

const fromBase64Url = (value: string): Uint8Array | undefined => {
  try {
    const padded =
      value.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (value.length % 4)) % 4);
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return bytes;
  } catch {
    return undefined;
  }
};

const randomToken = (byteLength = 32): string => {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return toBase64Url(bytes);
};

const sha256Base64Url = async (input: string): Promise<string> => {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(input));
  return toBase64Url(new Uint8Array(digest));
};

const importHmacKey = (secret: string): Promise<CryptoKey> =>
  crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
    "verify",
  ]);

export const signPayload = async <T extends object>(
  payload: T,
  secret: string,
): Promise<string> => {
  const body = toBase64Url(encoder.encode(JSON.stringify(payload)));
  const key = await importHmacKey(secret);
  const sig = await crypto.subtle.sign("HMAC", key, encoder.encode(body));
  return `${body}.${toBase64Url(new Uint8Array(sig))}`;
};

export const verifyPayload = async <T extends { readonly exp: number }>(
  token: string | undefined,
  secret: string,
): Promise<T | undefined> => {
  if (!token) return undefined;
  const dot = token.indexOf(".");
  if (dot <= 0 || dot === token.length - 1) return undefined;
  const body = token.slice(0, dot);
  const sigBytes = fromBase64Url(token.slice(dot + 1));
  if (!sigBytes) return undefined;

  const key = await importHmacKey(secret);
  const valid = await crypto.subtle.verify(
    "HMAC",
    key,
    sigBytes as BufferSource,
    encoder.encode(body),
  );
  if (!valid) return undefined;

  const rawBytes = fromBase64Url(body);
  if (!rawBytes) return undefined;
  try {
    const parsed = JSON.parse(decoder.decode(rawBytes)) as T;
    if (typeof parsed.exp !== "number" || Date.now() > parsed.exp) return undefined;
    return parsed;
  } catch {
    return undefined;
  }
};

export const parseCookies = (cookieHeader: string | undefined): Record<string, string> => {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(";")) {
    const eq = part.indexOf("=");
    if (eq <= 0) continue;
    const key = part.slice(0, eq).trim();
    const val = part.slice(eq + 1).trim();
    if (key) out[key] = val;
  }
  return out;
};

export const buildCookie = (
  name: string,
  value: string,
  options: { readonly maxAgeSeconds: number; readonly secure: boolean },
): string => {
  const parts = [
    `${name}=${value}`,
    "Path=/",
    "HttpOnly",
    `Max-Age=${options.maxAgeSeconds}`,
    options.secure ? "SameSite=None" : "SameSite=Lax",
  ];
  if (options.secure) parts.push("Secure");
  return parts.join("; ");
};

export const createSessionCookie = async (
  user: AuthUser,
  secret: string,
  secure: boolean,
): Promise<string> => {
  const token = await signPayload<SessionPayload>(
    { ...user, exp: Date.now() + SESSION_TTL_MS },
    secret,
  );
  return buildCookie(SESSION_COOKIE, token, {
    maxAgeSeconds: Math.floor(SESSION_TTL_MS / 1000),
    secure,
  });
};

export const clearSessionCookie = (secure: boolean): string =>
  buildCookie(SESSION_COOKIE, "", { maxAgeSeconds: 0, secure });

export const readSessionUser = async (
  cookieHeader: string | undefined,
  secret: string,
): Promise<AuthUser | undefined> => {
  const cookies = parseCookies(cookieHeader);
  const payload = await verifyPayload<SessionPayload>(cookies[SESSION_COOKIE], secret);
  if (!payload) return undefined;
  if (typeof payload.author !== "string" || !payload.author.trim()) return undefined;
  if (payload.provider !== "google" && payload.provider !== "github") return undefined;
  return { author: payload.author, provider: payload.provider };
};

export const startOAuthFlow = async (params: {
  readonly provider: AuthProvider;
  readonly callbackUrl: string;
  readonly returnOrigin: string;
  readonly config: OAuthEnvConfig;
  readonly secure: boolean;
}): Promise<
  | { readonly authorizeUrl: string; readonly stateCookie: string }
  | { readonly error: string; readonly status: number }
> => {
  const state = randomToken(24);
  const verifier = randomToken(32);

  const stateToken = await signPayload<OAuthStatePayload>(
    {
      provider: params.provider,
      state,
      verifier,
      returnOrigin: params.returnOrigin,
      exp: Date.now() + STATE_TTL_MS,
    },
    params.config.sessionSecret,
  );

  const stateCookie = buildCookie(STATE_COOKIE, stateToken, {
    maxAgeSeconds: Math.floor(STATE_TTL_MS / 1000),
    secure: params.secure,
  });

  if (params.provider === "google") {
    if (!params.config.googleClientId || !params.config.googleClientSecret) {
      return { error: "Google OAuth is not configured on this worker", status: 503 };
    }
    const challenge = await sha256Base64Url(verifier);
    const authUrl = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    authUrl.searchParams.set("client_id", params.config.googleClientId);
    authUrl.searchParams.set("redirect_uri", params.callbackUrl);
    authUrl.searchParams.set("response_type", "code");
    authUrl.searchParams.set("scope", "openid profile");
    authUrl.searchParams.set("state", state);
    authUrl.searchParams.set("code_challenge", challenge);
    authUrl.searchParams.set("code_challenge_method", "S256");
    authUrl.searchParams.set("prompt", "select_account");
    return { authorizeUrl: authUrl.toString(), stateCookie };
  }

  if (!params.config.githubClientId || !params.config.githubClientSecret) {
    return { error: "GitHub OAuth is not configured on this worker", status: 503 };
  }
  const authUrl = new URL("https://github.com/login/oauth/authorize");
  authUrl.searchParams.set("client_id", params.config.githubClientId);
  authUrl.searchParams.set("redirect_uri", params.callbackUrl);
  authUrl.searchParams.set("scope", "read:user");
  authUrl.searchParams.set("state", state);
  return { authorizeUrl: authUrl.toString(), stateCookie };
};

export const exchangeOAuthCode = async (params: {
  readonly provider: AuthProvider;
  readonly code: string;
  readonly verifier: string;
  readonly callbackUrl: string;
  readonly config: OAuthEnvConfig;
}): Promise<AuthUser | { readonly error: string }> => {
  if (params.provider === "google") {
    if (!params.config.googleClientId || !params.config.googleClientSecret) {
      return { error: "Google OAuth is not configured" };
    }

    const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code: params.code,
        client_id: params.config.googleClientId,
        client_secret: params.config.googleClientSecret,
        redirect_uri: params.callbackUrl,
        grant_type: "authorization_code",
        code_verifier: params.verifier,
      }),
    });
    if (!tokenRes.ok) return { error: "Google token exchange failed" };

    const tokenData = (await tokenRes.json()) as { access_token?: string };
    if (!tokenData.access_token) return { error: "Missing Google access token" };

    const userRes = await fetch("https://www.googleapis.com/oauth2/v3/userinfo", {
      headers: { authorization: `Bearer ${tokenData.access_token}` },
    });
    if (!userRes.ok) return { error: "Failed to fetch Google profile" };

    const profile = (await userRes.json()) as { name?: string; given_name?: string };
    const author = (profile.name ?? profile.given_name ?? "").trim();
    if (!author) return { error: "Google profile did not include a display name" };
    return { author, provider: "google" };
  }

  if (!params.config.githubClientId || !params.config.githubClientSecret) {
    return { error: "GitHub OAuth is not configured" };
  }

  const tokenRes = await fetch("https://github.com/login/oauth/access_token", {
    method: "POST",
    headers: {
      accept: "application/json",
      "content-type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({
      client_id: params.config.githubClientId,
      client_secret: params.config.githubClientSecret,
      code: params.code,
      redirect_uri: params.callbackUrl,
    }),
  });
  if (!tokenRes.ok) return { error: "GitHub token exchange failed" };

  const tokenData = (await tokenRes.json()) as { access_token?: string };
  if (!tokenData.access_token) return { error: "Missing GitHub access token" };

  const userRes = await fetch("https://api.github.com/user", {
    headers: {
      authorization: `Bearer ${tokenData.access_token}`,
      accept: "application/vnd.github+json",
      "user-agent": "chiubaca-doodlepad",
    },
  });
  if (!userRes.ok) return { error: "Failed to fetch GitHub profile" };

  const profile = (await userRes.json()) as { login?: string; name?: string };
  const author = profile.login ? `@${profile.login}` : (profile.name ?? "").trim();
  if (!author) return { error: "GitHub profile did not include a username" };
  return { author, provider: "github" };
};

export const popupCompletionHtml = (params: {
  readonly ok: boolean;
  readonly returnOrigin: string;
  readonly user?: AuthUser;
  readonly error?: string;
}): string => {
  const payload = JSON.stringify({
    type: "doodlepad:auth",
    ok: params.ok,
    user: params.user ?? null,
    error: params.error ?? null,
  }).replaceAll("<", "\\u003c");
  const targetOrigin = JSON.stringify(params.returnOrigin).replaceAll("<", "\\u003c");
  const fallbackUrl = JSON.stringify(
    `${params.returnOrigin}/doodlepad/?doodlepad_auth=${params.ok ? "ok" : "error"}`,
  ).replaceAll("<", "\\u003c");

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>Doodlepad sign-in</title>
  </head>
  <body>
    <p>${params.ok ? "Signed in! Returning to Doodlepad…" : "Sign-in failed. You can close this window."}</p>
    <script>
      (function () {
        var payload = ${payload};
        var targetOrigin = ${targetOrigin};
        if (window.opener && !window.opener.closed) {
          window.opener.postMessage(payload, targetOrigin);
          window.close();
        } else {
          window.location.replace(${fallbackUrl});
        }
      })();
    </script>
  </body>
</html>`;
};
