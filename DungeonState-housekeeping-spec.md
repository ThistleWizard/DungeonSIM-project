# DungeonState — Housekeeping: scoping spec (v1 slice)

*Three small, independent hardening items — CI, a schema version seam, and release
provenance — sized to land before the extension port and the occupants/fast-travel
live-verifies. None touches gameplay, the preset, or any renderer; each is separately
mergeable. Written against branch `occupants` (8a77307); nothing here conflicts with
`main` or `resolution-philosophy`, so land wherever is convenient and merge freely.*

**One-line scope:** a GitHub Actions workflow running the existing suite + typecheck on
every push/PR; an additive `meta.schema_version` field with a (currently empty) ordered
migration ladder applied in `readDungeon` before Zod parse; and a release checklist +
provenance note (committed `dist/` artifacts, preset attached, audited Tavern Helper
commit hash recorded) shaped to match what the extension port will require anyway.

**Why now, in one paragraph:** the extension port (see
`DungeonState-extension-assessment.md`) is exactly the class of change a CI net exists
for — a mechanical rewiring of adapters where the pure core must provably not move. The
schema version seam costs two lines today and a migration nightmare later (the lit-torch
save going dark was the first behavioral migration; the first *shape-changing* one will
not be absorbable by additive defaults). And the port's packaging requirement (ST
installs from git; `dist/` must be committed) is cheaper to adopt now, once, than to
retrofit under port pressure.

---

## 1. CI (`.github/workflows/ci.yml`)

One workflow, two jobs are overkill — one job, three steps:

```yaml
name: ci
on:
  push:
  pull_request:
jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: 20, cache: npm }
      - run: npm ci
      - run: npm run typecheck
      - run: npm test
```

Decisions inside the given:
- **All branches, not just main.** The multi-branch playtest-attribution workflow is the
  whole point — a red X on `resolution-philosophy` before merge is the value.
- **`npm ci`, not `npm install`** — the lockfile is authoritative; drift is a failure.
- **No build:script step in v1.** The esbuild bundle's correctness is live-verified by
  hand anyway; adding `npm run build:script` as a smoke step (does it bundle at all) is a
  cheap follow-up line once dist is committed (§3) — defer to avoid coupling §1 to §3.
- **No matrix.** One Node LTS. The deliverable runs in a browser; Node is only the test
  host.

**Done when:** the badge is green on `occupants` and a deliberately broken test on a
scratch branch goes red.

## 2. Schema version + migration ladder

### 2.1 The field

`MetaSchema` gains, additive and defaulted (the M1–M5-safe pattern):

```ts
schema_version: z.number().int().default(SCHEMA_VERSION),
```

with `export const SCHEMA_VERSION = 1;` in `schema.ts`. Every dungeon written from now
on self-describes. Old saves read back as version 1 via the default — correct, because
v1 is defined as "everything additive-defaulted to date."

### 2.2 The ladder (the actual deliverable — the seam, not the migrations)

New `src/migrate.ts`, pure, mirroring the module discipline:

```ts
interface Migration { from: number; migrate: (raw: unknown) => unknown; }
const LADDER: Migration[] = []; // empty at v1 — the seam is the point

export function migrateDungeon(raw: unknown): unknown {
  // read raw.meta.schema_version (default 1), apply LADDER steps in order
  // where step.from >= stored version, stamp SCHEMA_VERSION, return raw.
}
```

Wire-in: `store.ts`'s `readDungeon` calls `migrateDungeon(raw)` **before** the Zod
parse — migrations operate on the raw tree precisely because the current schema may no
longer parse the old shape. That is the entire wire-in; no other call site.

Rules the ladder commits to (write them as comments in the file):
- Migrations are **pure, ordered, and never deleted** — an N-version-old save replays
  the whole ladder.
- A migration handles exactly one version step (`from: N` produces version N+1 state).
- Additive-defaulted changes still need **no** migration and **no** version bump —
  the ladder is only for shape changes, renames, and semantic rewrites. Bump
  `SCHEMA_VERSION` only when appending a ladder step.

### 2.3 Tests

`tests/migrate.test.ts`: (a) versionless raw tree → stamped 1, unchanged otherwise;
(b) a synthetic two-step ladder (injected, not the real empty one) applies in order and
skips already-applied steps; (c) round-trip: `readDungeon` on a versionless fixture
parses clean under the current schema. Plus one `schema.test.ts` line: `emptyDungeon`
carries `SCHEMA_VERSION`.

**Done when:** the tests pass and `readDungeon` is the only caller.

## 3. Release provenance

Three files, no code:

- **`RELEASING.md`** — the checklist: suite green on CI → `npm run build:script` →
  commit `dist/dungeonstate.js` (un-gitignore `dist/` for this file only, or commit to a
  `release` branch per the extension assessment's resolved decision — follow that
  decision, don't relitigate it here) → regenerate + attach `DungeonSIM-Phase2.json` →
  tag `vX.Y.Z` → GitHub release with both artifacts attached and a delta-log-style
  change list.
- **`PROVENANCE.md`** — the audit trail the MVU finding earned: the Tavern Helper
  commit hash the vendored copy was taken from and the variable API audited against,
  the date, and one line on what was checked. When TH updates under the current stack,
  "is the API still what we audited?" becomes a diff against a recorded hash instead of
  archaeology. (Retires with the extension port; costs five minutes today.)
- **README** — a Releases install paragraph (download two files) above the
  build-from-source path.

**Done when:** `v0.2.0` exists on GitHub with both artifacts and a second human could
install from the release page alone.

## 4. Sequencing & non-goals

§1 first (it protects everything after), §2 and §3 in either order, all three before
the extension port branches. Explicit non-goals: no RNG pool (its own spec — design
sign-off pending), no dist-smoke CI step (follow-up after §3), no changes to preset,
schema semantics, applier invariants, or any renderer. Estimated total: under a day of
Claude Code at normal effort, comfortably parallel with occupants live-verify.
