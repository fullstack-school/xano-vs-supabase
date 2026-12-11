# xano-app

[![Built on Xano](https://img.shields.io/badge/built_on-Xano-0055FF)](https://xano.com)

_Describe xano-app here: what it does and who it is for._

The backend under [`xano/`](xano/) is TypeScript, authored with the
[Xano SDK](https://github.com/xano-sdk/sdk) and running on [Xano](https://xano.com). It runs
on your machine as the **Xano Engine** and ships to Xano's cloud with the same command.

## Quick start

```bash
npm install
npm run xano:deploy   # run the backend on the Xano Engine, on this machine
```

No Xano account needed. Then author your backend in [`xano/index.ts`](xano/index.ts),
starting with the walkthrough in [`xano/EXAMPLE.md`](xano/EXAMPLE.md), and rerun
`npm run xano:deploy` after each change.

## Run it on your machine

The Xano Engine is Xano running on your machine. `npm run xano:deploy` typechecks the
backend and deploys it to the engine: no sign-in, and no network round-trip.
It prints the backend URL and a link that opens the Xano editor on the engine.

- **It works on a fresh machine with nothing set.** The first run downloads the latest
  engine once per machine and pins its version in `package.json`. Commit that change, so
  everyone on the project runs the same engine.
- **It keeps your table rows across redeploys** (`--keep-data`). The first run seeds and
  later runs merge your changes in without re-seeding. Rows survive only in tables and columns that keep
  their names (a rename drops the old one with its rows), and only while the engine runs. An
  engine update or restart starts it empty and the next run seeds again.
  `npm run xano:deploy -- --reset` gives a clean, re-seeded slate.
- **Updates are yours to take.** When a newer engine ships, a deploy offers it and never
  applies it without a yes. `npx @xano/sdk local update` moves the pin on purpose,
  and `npx @xano/sdk local cache clear` reclaims the disk space. To try another engine
  without moving the pin, export `XANOSDK_ENGINE_OVERRIDE` with a version (`v0.1.5`)
  or an engine archive path.
- **The rest of the CLI follows.** After a local deploy, `npm run xano:test`,
  `npx @xano/sdk tables` and `npx @xano/sdk status` reach the engine with no flag.
  `npx @xano/sdk local stop <name>` shuts it down.

## Deploy to Xano's cloud

```bash
npx @xano/sdk login               # once, to authenticate against your Xano account
npm run xano:deploy:ephemeral   # typecheck, then ship the backend to an ephemeral
```

That deploys the backend to a live **ephemeral** environment on Xano and prints its URL.
Run it again to refresh the same environment; if it expired, a fresh one is created and
the new URL is called out. `npx @xano/sdk status` says who you are signed in as, which
workspace you are bound to, and which environment this project last deployed to. Your
**workspace** is reached through a release (`deploy --ephemeral --test`, `release create`,
`promote`); see the
[deploying guide](https://github.com/xano-sdk/sdk/blob/main/guides/deploying.md).

The other scripts:

- `npm run xano:test` runs the tests the DEPLOYED environment carries — the `tests`
  on a query, function, middleware, tool, prompt or resource and any `workflowTest()`. It compiles nothing, so
  deploy first. A failing suite exits 5, distinct from a crash. `npx @xano/sdk deploy
  ./xano/index.ts --test` does both in one step.
- `npm run xano:typecheck` type-checks `xano/` and its lambdas.
- `npm run xano:export` compiles the backend to `workspace.json` (don't commit it).

## `xano.lock` — commit it

Object identity derives from `(type, name)`, so a rename would otherwise change
an object's guid and the engine would **delete and recreate** it rather than
renaming it in place — losing its rows on a record-preserving import.
[`xano/xano.lock`](xano/xano.lock) freezes each guid and each API group's
canonical slug, so renames and re-deploys keep the same identities (and the same
public URLs).

Every build writes it — no flag — and it **must be committed**. Ignoring it means
each build mints identities and public URLs that are thrown away and re-invented
next time. If you release to a workspace that already exists, adopt what it
already serves first with `npx @xano/sdk lock import <live-bundle.json> --lock=xano/xano.lock`;
that is also the recovery path once identities have drifted.

```bash
npm run xano:check      # CI: fail on ANY build warning (it runs --strict), if the export
                        # would change xano.lock, or if the lock carries an entry no
                        # object matches — writes nothing and needs no secrets, so a
                        # fresh clone runs it as-is
```

To rename an object: rename it in code and run `npm run xano:export`. Only if it
warns of an orphaned entry, run the `npx @xano/sdk lock rename <kind> <old> <new>` it prints, then
export again. Every `lock` subcommand finds `xano/xano.lock` from the project entry, as
`export` does — `--entry=<file>` names another entry, `--lock=<path>` the lock itself.

## Calling the backend

`npm run xano:routes` writes `xano/routes.gen.ts` from the defs: every endpoint's verb,
path (`routePath("GET notes/{id}", { id })`) and request type (`RouteInputs["POST create_note"]`).
A client takes them from there, and response types from the query defs (`import type` +
`InferResponse`), rather than hand-typing a URL. `xano:check` fails on a missing or stale
copy — commit it. `npx @xano/sdk routes xano/index.ts` lists every endpoint's verb + path.

## Add-ons

Xano SDK is composable with other `@xano-sdk/*` packages:

- **[`@xano-sdk/auth`](https://www.npmjs.com/package/@xano-sdk/auth)** — turnkey
  authentication (user/login/signup tables and endpoints). Install it with
  `npx @xano/sdk marketplace install @xano-sdk/auth`, then register it in
  `xano/index.ts`. Authentication only — **not** authorization: it has no
  roles, permissions, or route guards, and its tokens carry no role claim.
  Enforce roles off the caller's row with `@xano/sdk`: spread
  `...guard.role(userTable, "admin")` into the endpoint's stack.
- More `@xano-sdk/*` packages register onto the same workspace. This list
  does not update itself — run `npx @xano/sdk marketplace list` for the live
  catalogue, `npx @xano/sdk marketplace search <words>` to narrow it, and
  `npx @xano/sdk marketplace details <package>` to see what an add-on installs and
  how to register it. All three work before you log in.

None of these ship with the scaffold. Install one only when you need it — an
add-on you never register is weight in `package.json` for nothing.

<!-- BEGIN:xanosdk-built-with -->
<!-- xanosdk 1.0.36 — generated; edits inside this block are overwritten -->

## Built with

- [Xano](https://xano.com) hosts everything under [`xano/`](xano/): the database, APIs,
  auth, background tasks, realtime, file storage and AI agents. It runs on your machine as
  the Xano Engine and in the cloud from the same command. [Docs](https://docs.xano.com) ·
  [Community](https://community.xano.com)
- [Xano SDK](https://github.com/xano-sdk/sdk) is the TypeScript the backend is authored in.
  The [guides](https://github.com/xano-sdk/sdk/blob/main/guides/README.md) cover signing in
  and deploying, releasing to production, the typed frontend, and every CLI command.
<!-- END:xanosdk-built-with -->
