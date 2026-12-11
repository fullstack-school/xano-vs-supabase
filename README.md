# xano-vs-supabase

[![ci](https://github.com/fullstack-school/xano-vs-supabase/actions/workflows/ci.yml/badge.svg)](https://github.com/fullstack-school/xano-vs-supabase/actions/workflows/ci.yml) [![Node 24.7+](https://img.shields.io/badge/node-24.7%2B-2f6f4f)](https://nodejs.org) [![Article](https://img.shields.io/badge/article-fullstack.school-2f6f4f)](https://fullstack.school/xano-vs-supabase/) [![Open in Codespaces](https://img.shields.io/badge/open_in-Codespaces-24292f?logo=github&logoColor=white)](https://codespaces.new/fullstack-school/xano-vs-supabase)

One expenses API, built from one spec by the same coding agent on Xano and on Supabase, and one shared test suite of 27 tests that runs against both, on your machine with no account.

<!-- run -->
```console
$ npm test
…
ℹ tests 27
ℹ pass 27
ℹ fail 0
```

## What it shows

The agent never saw the tests. Here is what they found, from [Xano vs Supabase for an app your agent builds, with one test suite](https://fullstack.school/xano-vs-supabase/):

| Version | Tool calls | Shared tests passed | What failed |
|---|---|---|---|
| Xano, first version (written before the engine could run) | 26 | 25 of 27 | `2026-13-45` stored as `2027-02-14`; a PATCH to `amount_cents: 0` saved |
| Xano, after the agent ran its own checks | 7 more | 27 of 27 | |
| Supabase, first version (the agent ran its own checks) | 16 | 26 of 27 | `spent_on: "yesterday"` stored as a date |
| Supabase, after one round with the failing test | 6 more | 27 of 27 | |

Both first versions failed on the same kind of input: a date string the platform parsed for them. The numbers for each run, with the machine and versions, are in [runs/results.json](runs/results.json).

## Run it

```bash
git clone https://github.com/fullstack-school/xano-vs-supabase.git && cd xano-vs-supabase
npm install
npm test
```

`npm test` starts each backend locally and runs the suite against it: the Xano Engine for `xano-app/`, and the Supabase local stack for `supabase-app/` (Docker when it's running, else the CLI's native runtime on Linux or Apple silicon). The Xano Engine asks you to accept [its license](https://docs.xano.com/legal/studio-and-engine-license) the first time it starts: in a terminal it asks, elsewhere `XANO_ENGINE_ACCEPT_LICENSE=yes` accepts it, and without either `npm test` skips the Xano half and says so. `npm test -- xano` or `npm test -- supabase` runs one half.

To see a first version fail, reverse its diff, restart, and run the suite:

```bash
git apply -R runs/xano-after-its-own-checks.diff && npm run xano:start && npm run xano:test
git apply -R runs/supabase-fix-round-1.diff && npm run supabase:reset && npm run supabase:test
```

`git apply runs/<name>.diff` puts the final version back.

## Use it in your project

Give your agent the tests it can't see until it says it's done. The useful ones check that a refused request stored nothing, not only its status:

<!-- include: test/expenses.test.ts#refused -->
```ts
// Refused means: the backend said no (a 4xx), and nothing was stored. Both halves are checked.
async function assertRefused(s: Session, input: Input, what: string) {
  const before = await count(s);
  const r = await b.create(s.token, input);
  assert.equal(r.ok, false, `${what} was accepted: ${JSON.stringify(r.data)}`);
  assert.ok(r.status >= 400 && r.status < 500, `${what}: expected a 4xx, got ${r.status}`);
  assert.equal(await count(s), before, `${what}: a row was stored anyway`);
}
```

Each backend sits behind one small adapter (`test/backends/`), so the same file tests a REST API and a supabase-js client. Write one for your backend and keep the tests.

## How it works

| File | What it does |
|---|---|
| `spec/APP.md` | The spec both agents got, word for word |
| `spec/XANO.md`, `spec/SUPABASE.md` | The interface each one had to expose, so one suite could drive both |
| `xano-app/` | The Xano agent's backend: `xano/index.ts` (tables, endpoints, functions), on the Xano SDK |
| `supabase-app/` | The Supabase agent's backend: `supabase/migrations/` (table, RLS, grants, the summary function) and `supabase/config.jsonc` |
| `test/expenses.test.ts` | The shared suite |
| `test/backends/` | One adapter per backend, and the schema check that reads each one's indexes |
| `runs/` | The recorded run and the two diffs from first version to green |
| `src/run.ts` | `npm test`: start each backend, run the suite |

The Supabase agent changed two settings in `supabase/config.jsonc` (`max_rows` to 100, `minimum_password_length` to 8). That file configures the local stack. A hosted project gets them from `supabase config push`, not from the migrations, so a deploy that only runs migrations leaves the hosted project on its own settings (`supabase init` writes 1,000 rows and 6 characters).

## What the tests prove

- A sign-up needs a password of 8 characters or more, an email signs up once, and a wrong password gets nothing.
- Each validation rule refuses bad input with a 4xx and stores nothing: amount, currency, category, note and date.
- A `user_id` in the body never gives an expense to someone else, on create or on update.
- A stranger can't read, change or delete another user's expense, and a request without a token gets no data.
- No list returns more than 100 rows, with or without a limit.
- The monthly summary counts only the caller's expenses in that month.
- The expenses table has an index that starts with the owner's id.

## Limits

One run per backend, with one agent and one model: a second run could fail different tests. The suite checks behavior over HTTP, not speed, so the index test only checks that the index exists. Supabase Realtime, Xano Realtime, storage and the visual editors aren't exercised. The Supabase native runtime is experimental.

MIT licence. Questions and corrections: [open an issue](https://github.com/fullstack-school/xano-vs-supabase/issues).
