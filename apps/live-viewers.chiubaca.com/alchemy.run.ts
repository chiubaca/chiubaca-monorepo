import * as Alchemy from "alchemy";
import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Effect from "effect/Effect";
import LiveViewers from "./src/worker.ts";

/**
 * Infrastructure for the chiubaca.com live reader tracker.
 *
 * `LiveViewers` hosts the `Presence` Durable Object (one instance per blog
 * slug) and serves WebSocket presence/chat at `live-viewers.chiubaca.com`.
 *
 * Deploy with `pnpm alchemy deploy`; run locally with `pnpm alchemy dev`
 * (the worker listens on http://localhost:1337).
 */
export default Alchemy.Stack(
  "ChiubacaLiveViewers",
  {
    providers: Cloudflare.providers(),
    state: Cloudflare.state(),
  },
  Effect.gen(function* () {
    const worker = yield* LiveViewers;

    return {
      url: worker.url,
      urls: worker.urls,
    };
  }),
);
