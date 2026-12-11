# AGENTS.md

Instructions for coding agents working in this repo. It is the example code for the fullstack.school
article "Xano vs Supabase for an app your agent builds, with one test suite" (https://fullstack.school/xano-vs-supabase/).

- Node 24.7 or later runs the TypeScript in `src/` and `test/` directly: no build step. Imports use the
  `.ts` extension, and only type syntax Node can strip is allowed (`erasableSyntaxOnly`).
- `npm run check` runs the type check, Biome and the tests. Run it before you finish.
- The README is checked in CI against the fullstack.school README standard
  (https://github.com/fullstack-school/example-kit). Code blocks marked `<!-- include: file#region -->` are
  copied from the `#region` markers in the source: change the source, then run
  `npx --yes -p github:fullstack-school/example-kit check-readme --fix`.
- `xano-app/` and `supabase-app/` are what two coding agents wrote from `spec/APP.md`; `runs/` records how they
  got there. Change them only to fix a bug the shared suite (`test/expenses.test.ts`) shows, and record it in `runs/`.
- The Xano Engine needs its license accepted before it first starts (`XANO_ENGINE_ACCEPT_LICENSE=yes` means you
  agree to https://docs.xano.com/legal/studio-and-engine-license). Never set it on the owner's behalf: ask.
