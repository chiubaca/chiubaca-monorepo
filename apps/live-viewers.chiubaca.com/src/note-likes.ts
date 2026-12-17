import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Effect from "effect/Effect";

export interface LikesState {
  readonly count: number;
  readonly liked: boolean;
}

const VOTER_ID_PATTERN = /^[a-zA-Z0-9_-]{8,80}$/;

export const normalizeVoterId = (value: unknown): string | undefined => {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return VOTER_ID_PATTERN.test(trimmed) ? trimmed : undefined;
};

/**
 * One SQLite-backed Durable Object instance per permanent note slug.
 *
 * Owns durable like state separately from the ephemeral `Presence` DO so
 * presence/chat can be reset or refactored without risking user data.
 */
export default class NoteLikes extends Cloudflare.DurableObject<NoteLikes>()(
  "NoteLikes",
  Effect.gen(function* () {
    const state = yield* Cloudflare.DurableObjectState;

    return Effect.gen(function* () {
      yield* state.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS likes (
          voter_id TEXT PRIMARY KEY,
          created_at INTEGER NOT NULL
        )
      `);

      const readCount = Effect.gen(function* () {
        const cursor = yield* state.storage.sql.exec<{ count: number }>(
          "SELECT COUNT(*) AS count FROM likes",
        );
        const row = yield* cursor.one();
        return Number(row.count ?? 0);
      });

      const hasLiked = (voterId: string | undefined) =>
        voterId === undefined
          ? Effect.succeed(false)
          : Effect.gen(function* () {
              const cursor = yield* state.storage.sql.exec<{ found: number }>(
                "SELECT 1 AS found FROM likes WHERE voter_id = ? LIMIT 1",
                voterId,
              );
              const rows = yield* cursor.toArray();
              return rows.length > 0;
            });

      return {
        getLikes: (rawVoterId?: string) =>
          Effect.gen(function* () {
            const voterId = normalizeVoterId(rawVoterId);
            const [count, liked] = yield* Effect.all([readCount, hasLiked(voterId)]);
            return { count, liked } satisfies LikesState;
          }),

        toggleLike: (rawVoterId: string) =>
          Effect.gen(function* () {
            const voterId = normalizeVoterId(rawVoterId);
            if (!voterId) {
              const count = yield* readCount;
              return { count, liked: false } satisfies LikesState;
            }

            const alreadyLiked = yield* hasLiked(voterId);
            if (alreadyLiked) {
              yield* state.storage.sql.exec("DELETE FROM likes WHERE voter_id = ?", voterId);
            } else {
              yield* state.storage.sql.exec(
                "INSERT OR IGNORE INTO likes (voter_id, created_at) VALUES (?, ?)",
                voterId,
                Date.now(),
              );
            }

            const count = yield* readCount;
            return { count, liked: !alreadyLiked } satisfies LikesState;
          }),
      };
    });
  }),
) {}
