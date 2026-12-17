import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Effect from "effect/Effect";
import * as HttpServerRequest from "effect/http/HttpServerRequest";
import * as HttpServerResponse from "effect/http/HttpServerResponse";

const MAX_NAME_LENGTH = 24;
const MAX_CHAT_LENGTH = 400;
const MAX_FRAME_BYTES = 2_000;

const ADJECTIVES = [
  "Quiet",
  "Curious",
  "Amber",
  "Steady",
  "Wandering",
  "Patient",
  "Sunlit",
  "Careful",
  "Thoughtful",
  "Restless",
  "Gentle",
  "Bright",
] as const;

const NOUNS = [
  "Heron",
  "Otter",
  "Fox",
  "Moth",
  "Sparrow",
  "Badger",
  "Hare",
  "Wren",
  "Owl",
  "Magpie",
  "Hedgehog",
  "Stoat",
] as const;

export interface Reader {
  readonly id: string;
  readonly name: string;
}

export interface ChatMessage {
  readonly id: string;
  readonly readerId: string;
  readonly name: string;
  readonly text: string;
  readonly sentAt: number;
}

type SocketAttachment = {
  readonly connId: string;
  readonly reader: Reader;
};

type ServerMessage =
  | {
      readonly type: "welcome";
      readonly you: Reader;
      readonly readers: ReadonlyArray<Reader>;
    }
  | { readonly type: "presence"; readonly readers: ReadonlyArray<Reader> }
  | { readonly type: "chat"; readonly message: ChatMessage }
  | { readonly type: "likes"; readonly count: number }
  | { readonly type: "pong" };

type Session = {
  readonly reader: Reader;
  readonly socket: Cloudflare.WebSocket;
  readonly connId: string;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const cleanText = (value: string, maxLength: number): string => {
  // Keep readable punctuation but drop control characters (including newlines in names).
  let cleaned = "";
  for (const character of value) {
    const code = character.codePointAt(0) ?? 0;
    const isControl = code < 0x20 || code === 0x7f;
    cleaned += isControl ? " " : character;
  }
  cleaned = cleaned.replace(/\s+/g, " ").trim();
  return Array.from(cleaned).slice(0, maxLength).join("").trim();
};

const cleanChatText = (value: string): string => {
  let cleaned = "";
  for (const character of value) {
    const code = character.codePointAt(0) ?? 0;
    if (character === "\n" || character === "\t") {
      cleaned += character === "\t" ? " " : "\n";
      continue;
    }
    const isControl = code < 0x20 || code === 0x7f;
    if (!isControl) cleaned += character;
  }
  cleaned = cleaned
    .split("\n")
    .map((line) => line.replace(/ {2,}/g, " ").trimEnd())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return Array.from(cleaned).slice(0, MAX_CHAT_LENGTH).join("").trim();
};

const randomName = (): string => {
  const adjective = ADJECTIVES[Math.floor(Math.random() * ADJECTIVES.length)]!;
  const noun = NOUNS[Math.floor(Math.random() * NOUNS.length)]!;
  return `${adjective} ${noun}`;
};

const normalizeReaderId = (value: string | null): string | undefined => {
  if (!value) return undefined;
  const trimmed = value.trim();
  if (!/^[a-zA-Z0-9_-]{8,80}$/.test(trimmed)) return undefined;
  return trimmed;
};

const decodeMessage = (message: string | ArrayBuffer): string | undefined => {
  if (typeof message === "string") {
    return new TextEncoder().encode(message).byteLength > MAX_FRAME_BYTES ? undefined : message;
  }
  if (message.byteLength > MAX_FRAME_BYTES) return undefined;
  try {
    return new TextDecoder().decode(message);
  } catch {
    return undefined;
  }
};

const sendRaw = (socket: Cloudflare.WebSocket, payload: string): void => {
  try {
    socket.ws.send(payload);
  } catch {
    // The peer is already closing; its close handler removes the session.
  }
};

const closeRaw = (socket: Cloudflare.WebSocket, code: number, reason: string): void => {
  try {
    socket.ws.close(code, reason);
  } catch {
    // Already closed.
  }
};

const serializeAttachment = (socket: Cloudflare.WebSocket, attachment: SocketAttachment): void => {
  try {
    socket.serializeAttachment(attachment);
  } catch {
    // Best effort; a socket without an attachment is dropped on the next event.
  }
};

const deserializeAttachment = (socket: Cloudflare.WebSocket): SocketAttachment | undefined => {
  try {
    const raw = socket.deserializeAttachment<unknown>();
    if (!isRecord(raw)) return undefined;
    const { connId, reader } = raw;
    if (typeof connId !== "string" || !isRecord(reader)) return undefined;
    const { id, name } = reader;
    if (typeof id !== "string" || typeof name !== "string") return undefined;
    return { connId, reader: { id, name } };
  } catch {
    return undefined;
  }
};

/**
 * One Durable Object instance per blog slug. It tracks the readers currently
 * connected over hibernatable WebSockets and relays live chat between them.
 *
 * Nothing needs durable storage: presence is the set of open sockets, and
 * each socket carries its reader identity as an attachment that survives
 * hibernation. When Cloudflare evicts the object, the constructor re-runs and
 * rebuilds the in-memory session map from `state.getWebSockets()`.
 */
export default class Presence extends Cloudflare.DurableObject<Presence>()(
  "Presence",
  Effect.gen(function* () {
    const state = yield* Cloudflare.DurableObjectState;

    return Effect.gen(function* () {
      const sessions = new Map<string, Session>();

      for (const socket of yield* state.getWebSockets()) {
        const attachment = deserializeAttachment(socket);
        if (!attachment) {
          closeRaw(socket, 1011, "Invalid session");
          continue;
        }
        const existing = sessions.get(attachment.reader.id);
        if (existing) {
          // Only one live connection per reader id; keep the newest socket.
          closeRaw(existing.socket, 4000, "Replaced by a newer connection");
        }
        sessions.set(attachment.reader.id, {
          reader: attachment.reader,
          socket,
          connId: attachment.connId,
        });
      }

      const readers = (): ReadonlyArray<Reader> =>
        Array.from(sessions.values(), ({ reader }) => reader);

      const sendTo = (socket: Cloudflare.WebSocket, message: ServerMessage): void => {
        sendRaw(socket, JSON.stringify(message));
      };

      const broadcast = (message: ServerMessage): void => {
        const payload = JSON.stringify(message);
        for (const session of sessions.values()) {
          sendRaw(session.socket, payload);
        }
      };

      const broadcastPresence = (): void => {
        broadcast({ type: "presence", readers: readers() });
      };

      const uniqueName = (requested: string, readerId: string): string => {
        const base = requested || randomName();
        const taken = new Set(
          Array.from(sessions.values())
            .filter((session) => session.reader.id !== readerId)
            .map((session) => session.reader.name.toLowerCase()),
        );
        if (!taken.has(base.toLowerCase())) return base;
        for (let suffix = 2; suffix < 100; suffix += 1) {
          const candidate = `${base} ${suffix}`;
          if (!taken.has(candidate.toLowerCase())) return candidate;
        }
        return `${base} ${readerId.slice(0, 4)}`;
      };

      const removeSession = (socket: Cloudflare.WebSocket, attachment?: SocketAttachment): void => {
        const parsed = attachment ?? deserializeAttachment(socket);
        if (!parsed) return;
        const current = sessions.get(parsed.reader.id);
        if (!current || current.connId !== parsed.connId) return;
        sessions.delete(parsed.reader.id);
        broadcastPresence();
      };

      return {
        fetch: Effect.gen(function* () {
          const request = yield* HttpServerRequest.HttpServerRequest;
          const upgrade = request.headers["upgrade"] ?? request.headers.upgrade;
          if (typeof upgrade !== "string" || upgrade.toLowerCase() !== "websocket") {
            return HttpServerResponse.text("Expected Upgrade: websocket", {
              status: 426,
              headers: { "content-type": "text/plain; charset=utf-8" },
            });
          }

          const url = new URL(request.url, "http://live-viewers.internal");
          const readerId = normalizeReaderId(url.searchParams.get("id")) ?? crypto.randomUUID();
          const requestedName = cleanText(url.searchParams.get("name") ?? "", MAX_NAME_LENGTH);

          const previous = sessions.get(readerId);
          if (previous) {
            closeRaw(previous.socket, 4000, "Replaced by a newer connection");
            sessions.delete(readerId);
          }

          const reader: Reader = {
            id: readerId,
            name: uniqueName(requestedName, readerId),
          };
          const connId = crypto.randomUUID();

          const [response, socket] = yield* Cloudflare.upgrade({ tags: [`reader:${readerId}`] });
          const attachment: SocketAttachment = { connId, reader };
          serializeAttachment(socket, attachment);
          sessions.set(readerId, { reader, socket, connId });

          sendTo(socket, { type: "welcome", you: reader, readers: readers() });
          broadcastPresence();

          return response;
        }),

        webSocketMessage: (socket: Cloudflare.WebSocket, message: string | ArrayBuffer) =>
          Effect.sync(() => {
            const attachment = deserializeAttachment(socket);
            if (!attachment) return;
            const session = sessions.get(attachment.reader.id);
            if (!session || session.connId !== attachment.connId) return;

            const text = decodeMessage(message);
            if (text === undefined) return;

            let parsed: unknown;
            try {
              parsed = JSON.parse(text);
            } catch {
              return;
            }
            if (!isRecord(parsed)) return;

            if (parsed.type === "ping") {
              sendTo(socket, { type: "pong" });
              return;
            }

            if (parsed.type !== "chat" || typeof parsed.text !== "string") return;
            const body = cleanChatText(parsed.text);
            if (!body) return;

            const chatMessage: ChatMessage = {
              id: crypto.randomUUID(),
              readerId: session.reader.id,
              name: session.reader.name,
              text: body,
              sentAt: Date.now(),
            };
            broadcast({ type: "chat", message: chatMessage });
          }),

        webSocketClose: (socket: Cloudflare.WebSocket, code: number, reason: string) =>
          Effect.sync(() => {
            closeRaw(socket, code, reason);
            removeSession(socket);
          }),

        webSocketError: (socket: Cloudflare.WebSocket, _error: unknown) =>
          Effect.sync(() => {
            removeSession(socket);
          }),

        /** Presence routed by the Worker, which knows the blog slug. */
        getPresenceForSlug: (slug: string) =>
          Effect.succeed({
            slug,
            readers: readers(),
          }),

        /** Relay a durable like-count update from NoteLikes to live readers. */
        broadcastLikes: (count: number) =>
          Effect.sync(() => {
            broadcast({ type: "likes", count });
          }),
      };
    });
  }),
) {}
