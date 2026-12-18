import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Effect from "effect/Effect";
import * as HttpServerRequest from "effect/http/HttpServerRequest";
import * as HttpServerResponse from "effect/http/HttpServerResponse";

export type DoodleColorId = "ink" | "ochre" | "terracotta" | "pine" | "cobalt" | "plum";
export type AuthProvider = "google" | "github";
export type DoodlePoint = readonly [number, number];

export interface DoodleStroke {
  readonly colorId: DoodleColorId;
  readonly width: number;
  readonly seed: number;
  readonly points: ReadonlyArray<DoodlePoint>;
}

export interface SavedDoodle {
  readonly id: string;
  readonly author: string;
  readonly provider: AuthProvider;
  readonly stampX: number;
  readonly stampY: number;
  readonly rotation: number;
  readonly colorId: DoodleColorId;
  readonly createdAt: number;
  readonly strokes: ReadonlyArray<DoodleStroke>;
}

export interface CreateDoodleInput {
  readonly author: string;
  readonly provider: AuthProvider;
  readonly stampX: number;
  readonly stampY: number;
  readonly rotation: number;
  readonly colorId: DoodleColorId;
  readonly strokes: ReadonlyArray<DoodleStroke>;
}

type DoodleRow = {
  readonly id: string;
  readonly author: string;
  readonly provider: string;
  readonly stamp_x: number;
  readonly stamp_y: number;
  readonly rotation: number;
  readonly color_id: string;
  readonly strokes_json: string;
  readonly created_at: number;
};

type SocketAttachment = {
  readonly connId: string;
};

type ServerMessage =
  | {
      readonly type: "welcome";
      readonly liveCount: number;
      readonly doodles: ReadonlyArray<SavedDoodle>;
    }
  | { readonly type: "presence"; readonly liveCount: number }
  | { readonly type: "doodle"; readonly doodle: SavedDoodle }
  | { readonly type: "pong" };

const VALID_COLORS = new Set<DoodleColorId>([
  "ink",
  "ochre",
  "terracotta",
  "pine",
  "cobalt",
  "plum",
]);

const MAX_STROKES = 120;
const MAX_POINTS_PER_STROKE = 600;
const MAX_TOTAL_POINTS = 12_000;
const MAX_DOODLES_RETURNED = 300;
const MAX_FRAME_BYTES = 1_024;
const MAX_AUTHOR_LENGTH = 40;
const MIN_COORD = -10_000;
const MAX_COORD = 10_000;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isFiniteInRange = (value: unknown, min: number, max: number): value is number =>
  typeof value === "number" && Number.isFinite(value) && value >= min && value <= max;

const cleanAuthor = (value: string): string => {
  let cleaned = "";
  for (const ch of value) {
    const code = ch.codePointAt(0) ?? 0;
    cleaned += code < 0x20 || code === 0x7f ? " " : ch;
  }
  return Array.from(cleaned.replace(/\s+/g, " ").trim())
    .slice(0, MAX_AUTHOR_LENGTH)
    .join("")
    .trim();
};

export const validateDoodlePayload = (
  raw: unknown,
  author: string,
  provider: AuthProvider,
):
  | { readonly ok: true; readonly value: CreateDoodleInput }
  | { readonly ok: false; readonly error: string } => {
  if (!isRecord(raw)) return { ok: false, error: "Invalid JSON body" };

  const cleanName = cleanAuthor(author);
  if (!cleanName) return { ok: false, error: "Missing author name" };

  const rawStrokes = raw.strokes;
  if (!Array.isArray(rawStrokes) || rawStrokes.length === 0) {
    return { ok: false, error: "At least one stroke is required" };
  }
  if (rawStrokes.length > MAX_STROKES) {
    return { ok: false, error: `Too many strokes (max ${MAX_STROKES})` };
  }

  let totalPoints = 0;
  const strokes: DoodleStroke[] = [];

  for (const item of rawStrokes) {
    if (!isRecord(item)) return { ok: false, error: "Invalid stroke" };
    const colorId = item.colorId;
    if (typeof colorId !== "string" || !VALID_COLORS.has(colorId as DoodleColorId)) {
      return { ok: false, error: "Invalid stroke colour" };
    }
    if (!isFiniteInRange(item.width, 0.5, 24)) {
      return { ok: false, error: "Invalid stroke width" };
    }
    const seed = isFiniteInRange(item.seed, 1, 2_147_483_647)
      ? Math.floor(item.seed)
      : Math.floor(Math.random() * 1_000_000) + 1;

    if (!Array.isArray(item.points) || item.points.length === 0) {
      return { ok: false, error: "Stroke must contain points" };
    }
    if (item.points.length > MAX_POINTS_PER_STROKE) {
      return { ok: false, error: `Stroke too long (max ${MAX_POINTS_PER_STROKE} points)` };
    }

    totalPoints += item.points.length;
    if (totalPoints > MAX_TOTAL_POINTS) {
      return { ok: false, error: `Doodle too complex (max ${MAX_TOTAL_POINTS} points)` };
    }

    const points: DoodlePoint[] = [];
    for (const pt of item.points) {
      if (
        !Array.isArray(pt) ||
        pt.length !== 2 ||
        !isFiniteInRange(pt[0], MIN_COORD, MAX_COORD) ||
        !isFiniteInRange(pt[1], MIN_COORD, MAX_COORD)
      ) {
        return { ok: false, error: "Invalid point coordinates" };
      }
      points.push([Math.round(pt[0] * 10) / 10, Math.round(pt[1] * 10) / 10]);
    }

    strokes.push({
      colorId: colorId as DoodleColorId,
      width: Math.round(item.width * 10) / 10,
      seed,
      points,
    });
  }

  const stampX = isFiniteInRange(raw.stampX, MIN_COORD, MAX_COORD)
    ? Math.round(raw.stampX * 10) / 10
    : strokes[0]!.points[0]![0];
  const stampY = isFiniteInRange(raw.stampY, MIN_COORD, MAX_COORD)
    ? Math.round(raw.stampY * 10) / 10
    : strokes[0]!.points[0]![1];
  const rotation = isFiniteInRange(raw.rotation, -12, 12)
    ? Math.round(raw.rotation * 10) / 10
    : Math.round((Math.random() * 5 - 2.5) * 10) / 10;

  const rawColor = raw.colorId;
  const colorId: DoodleColorId =
    typeof rawColor === "string" && VALID_COLORS.has(rawColor as DoodleColorId)
      ? (rawColor as DoodleColorId)
      : strokes[strokes.length - 1]!.colorId;

  return {
    ok: true,
    value: {
      author: cleanName,
      provider,
      stampX,
      stampY,
      rotation,
      colorId,
      strokes,
    },
  };
};

const rowToDoodle = (row: DoodleRow): SavedDoodle | undefined => {
  try {
    const strokes = JSON.parse(row.strokes_json) as DoodleStroke[];
    if (!Array.isArray(strokes)) return undefined;
    const provider: AuthProvider = row.provider === "github" ? "github" : "google";
    const colorId: DoodleColorId = VALID_COLORS.has(row.color_id as DoodleColorId)
      ? (row.color_id as DoodleColorId)
      : "ink";
    return {
      id: row.id,
      author: row.author,
      provider,
      stampX: row.stamp_x,
      stampY: row.stamp_y,
      rotation: row.rotation,
      colorId,
      createdAt: row.created_at,
      strokes,
    };
  } catch {
    return undefined;
  }
};

const sendRaw = (socket: Cloudflare.WebSocket, payload: string): void => {
  try {
    socket.ws.send(payload);
  } catch {
    // Peer is already closing; close handler cleans up.
  }
};

const closeRaw = (socket: Cloudflare.WebSocket, code: number, reason: string): void => {
  try {
    socket.ws.close(code, reason);
  } catch {
    // Already closed.
  }
};

const deserializeAttachment = (socket: Cloudflare.WebSocket): SocketAttachment | undefined => {
  try {
    const raw = socket.deserializeAttachment<unknown>();
    if (!isRecord(raw) || typeof raw.connId !== "string") return undefined;
    return { connId: raw.connId };
  } catch {
    return undefined;
  }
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

/**
 * SQLite-backed + Hibernatable WebSocket Durable Object for the collaborative
 * Doodlepad board.
 *
 * - Persists stamped doodles in SQLite (`doodles` table).
 * - Tracks live connected guests across WebSocket hibernation.
 * - Broadcasts new doodles and live guest counts to all open sockets.
 */
export default class Doodlepad extends Cloudflare.DurableObject<Doodlepad>()(
  "Doodlepad",
  Effect.gen(function* () {
    const state = yield* Cloudflare.DurableObjectState;

    return Effect.gen(function* () {
      yield* state.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS doodles (
          id TEXT PRIMARY KEY,
          author TEXT NOT NULL,
          provider TEXT NOT NULL,
          stamp_x REAL NOT NULL,
          stamp_y REAL NOT NULL,
          rotation REAL NOT NULL,
          color_id TEXT NOT NULL,
          strokes_json TEXT NOT NULL,
          created_at INTEGER NOT NULL
        )
      `);

      yield* state.storage.sql.exec(`
        CREATE INDEX IF NOT EXISTS idx_doodles_created_at
        ON doodles (created_at DESC)
      `);

      const sockets = new Map<string, Cloudflare.WebSocket>();

      for (const socket of yield* state.getWebSockets()) {
        const attachment = deserializeAttachment(socket);
        if (!attachment) {
          closeRaw(socket, 1011, "Invalid session");
          continue;
        }
        sockets.set(attachment.connId, socket);
      }

      const liveCount = (): number => sockets.size;

      const sendTo = (socket: Cloudflare.WebSocket, message: ServerMessage): void => {
        sendRaw(socket, JSON.stringify(message));
      };

      const broadcast = (message: ServerMessage): void => {
        const payload = JSON.stringify(message);
        for (const socket of sockets.values()) {
          sendRaw(socket, payload);
        }
      };

      const readDoodles = Effect.gen(function* () {
        const cursor = yield* state.storage.sql.exec<DoodleRow>(
          `SELECT id, author, provider, stamp_x, stamp_y, rotation, color_id, strokes_json, created_at
           FROM doodles
           ORDER BY created_at ASC
           LIMIT ?`,
          MAX_DOODLES_RETURNED,
        );
        const rows = yield* cursor.toArray();
        const doodles: SavedDoodle[] = [];
        for (const row of rows) {
          const parsed = rowToDoodle(row);
          if (parsed) doodles.push(parsed);
        }
        return doodles;
      });

      const removeSocket = (socket: Cloudflare.WebSocket): void => {
        const attachment = deserializeAttachment(socket);
        if (!attachment) return;
        if (!sockets.delete(attachment.connId)) return;
        broadcast({ type: "presence", liveCount: liveCount() });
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

          const connId = crypto.randomUUID();
          const [response, socket] = yield* Cloudflare.upgrade({ tags: ["doodlepad"] });
          try {
            socket.serializeAttachment({ connId } satisfies SocketAttachment);
          } catch {
            // Best effort.
          }
          sockets.set(connId, socket);

          const doodles = yield* readDoodles;
          sendTo(socket, { type: "welcome", liveCount: liveCount(), doodles });
          broadcast({ type: "presence", liveCount: liveCount() });

          return response;
        }),

        webSocketMessage: (socket: Cloudflare.WebSocket, message: string | ArrayBuffer) =>
          Effect.sync(() => {
            const text = decodeMessage(message);
            if (!text) return;
            try {
              const parsed = JSON.parse(text) as unknown;
              if (isRecord(parsed) && parsed.type === "ping") {
                sendTo(socket, { type: "pong" });
              }
            } catch {
              // Ignore malformed frames.
            }
          }),

        webSocketClose: (socket: Cloudflare.WebSocket, code: number, reason: string) =>
          Effect.sync(() => {
            closeRaw(socket, code, reason);
            removeSocket(socket);
          }),

        webSocketError: (socket: Cloudflare.WebSocket, _error: unknown) =>
          Effect.sync(() => {
            removeSocket(socket);
          }),

        getBoard: () =>
          Effect.gen(function* () {
            const doodles = yield* readDoodles;
            return {
              liveCount: liveCount(),
              doodles,
            };
          }),

        addDoodle: (input: CreateDoodleInput) =>
          Effect.gen(function* () {
            const doodle: SavedDoodle = {
              id: crypto.randomUUID(),
              author: input.author,
              provider: input.provider,
              stampX: input.stampX,
              stampY: input.stampY,
              rotation: input.rotation,
              colorId: input.colorId,
              createdAt: Date.now(),
              strokes: input.strokes,
            };

            yield* state.storage.sql.exec(
              `INSERT INTO doodles (
                id, author, provider, stamp_x, stamp_y, rotation, color_id, strokes_json, created_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
              doodle.id,
              doodle.author,
              doodle.provider,
              doodle.stampX,
              doodle.stampY,
              doodle.rotation,
              doodle.colorId,
              JSON.stringify(doodle.strokes),
              doodle.createdAt,
            );

            broadcast({ type: "doodle", doodle });
            return doodle;
          }),
      };
    });
  }),
) {}
