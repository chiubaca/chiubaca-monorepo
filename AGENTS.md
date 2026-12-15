<!--VITE PLUS START-->

# Using Vite+, the Unified Toolchain for the Web

This project is using Vite+, a unified toolchain built on top of Vite, Rolldown, Vitest, tsdown, Oxlint, Oxfmt, and Vite Task. Vite+ wraps runtime management, package management, and frontend tooling in a single global CLI called `vp`. Vite+ is distinct from Vite, and it invokes Vite through `vp dev` and `vp build`. Run `vp help` to print a list of commands and `vp <command> --help` for information about a specific command.

Docs are local at `node_modules/vite-plus/docs` or online at https://viteplus.dev/guide/.

## Built-in Commands vs Scripts

`vp <name>` runs a built-in command. `vp run <name>` runs a `package.json` script or a `vite.config.ts` task. Scripts cannot overwrite built-ins, so `vp dev` and `vp run dev` may do different things. Check `package.json` and `vite.config.ts` first, and run `vp run <name>` when the project defines a script or task with that name.

## Running Scripts

Run TypeScript and JavaScript files with `vpx <file>`, for example `vpx ./scripts/seed.ts --dry-run`. It handles enums, decorators, JSX, and tsconfig `paths`, so do not add `tsx` or `ts-node` to run scripts. `vpx --watch <file>` reruns the file when a file it uses changes, in place of `tsx watch`. `vp node <file>` runs plain Node.js.

## Tool Versions

Run `vp toolchain` to show versions and relationships in the active Vite+
release. Add a tool name to select part of the graph. For example, run
`vp toolchain vite`. Use `--global` to ignore the local `vite-plus` package. Use
`vp why <package>` to show the package-manager dependency graph.

## Review Checklist

- [ ] Run `vp install` after pulling remote changes and before getting started.
- [ ] Run `vp check` and `vp test` to format, lint, type check and test changes.
- [ ] Check if there are `vite.config.ts` tasks or `package.json` scripts necessary for validation, run via `vp run <script>`.
- [ ] If setup, runtime, or package-manager behavior looks wrong, run `vp env doctor` and include its output when asking for help.

<!--VITE PLUS END-->

# Project Structure

This is a pnpm workspace monorepo for all `*.chiubaca.com` sites.

## Workspace layout

- `apps/*` — deployable apps/packages
- `libs/*` — shared source and one-off scripts (not published packages)
- `tmp-notes/` — transient clone of the external notes repo

## Apps

| App                            | Stack               | Purpose                                                           |
| ------------------------------ | ------------------- | ----------------------------------------------------------------- |
| `apps/chiubaca.com`            | Astro + Cloudflare  | Public website; consumes `fleeting-notes/` and `permanent-notes/` |
| `apps/notes.chiubaca.com`      | Cloudflare Worker   | Proxies `notes.chiubaca.com` to `chiubaca.com/fleeting-notes/`    |
| `apps/newsletter.chiubaca.com` | Astro + Cloudflare  | Newsletter site                                                   |
| `apps/im.chiubaca.com`         | Vite                | Minimal `index.html` app                                          |
| `apps/mecha.chiubaca.com`      | React + R3F + Vite+ | Interactive cyberpunk 3D mecha skills portfolio                   |
| `apps/n64.chiubaca.com`        | WebGL + Cloudflare  | Interactive N64 Mario 64 style 3D face-stretching site            |

## Shared libraries

- `libs/remark-plugins/` — remark plugins used by `chiubaca.com` to rewrite Obsidian-style links and local image URLs
- `libs/scripts/` — helper scripts, including `migrate-notes.sh` for copying notes/attachments into `apps/chiubaca.com`

## Notes pipeline

1. `pnpm run notes:download` — clone notes into `tmp-notes/`
2. `pnpm run notes:migrate` — copy notes + attachments into `apps/chiubaca.com`
3. `pnpm run chiubaca.com:build` — build the site
4. `pnpm run chiubaca.com:deploy` — deploy to Cloudflare

## Testing preferences

- Do not add unit tests unless explicitly requested.
