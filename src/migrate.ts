/**
 * migrate.ts — the schema-version migration seam (housekeeping §2), pure.
 *
 * The DELIVERABLE here is the seam, not any migration: the ladder is empty at 2.0.
 * `migrateDungeon` runs on the RAW tree in `loadDungeon` BEFORE the Zod parse —
 * precisely because a shape-changed old save may no longer parse under the current
 * schema, so it must be repaired first.
 *
 * Versions are STRINGS (matching meta.schema_version, e.g. '2.0', '2.1'). Each ladder
 * step upgrades one version hop; an N-version-old save replays the chain to reach the
 * current version.
 *
 * Rules the ladder commits to (NEVER break these):
 *   - Migrations are PURE, ORDERED, and NEVER DELETED — an N-version-old save replays
 *     the whole chain.
 *   - Each step handles exactly ONE version hop (`from` -> `to`).
 *   - Additive-defaulted schema changes need NO migration and NO version bump — the
 *     ladder is only for shape changes, renames, and semantic rewrites. Bump
 *     SCHEMA_VERSION (schema.ts) only when you APPEND a step here.
 */

export interface Migration {
  from: string; // the version this step upgrades FROM
  to: string; // ...TO (must be reached by a later step, or be the current version)
  migrate: (raw: any) => any; // PURE raw-tree transform; runs BEFORE Zod parse
}

/**
 * The ordered migration ladder. EMPTY at 2.0 — the seam is the point. Append a
 * `{ from, to, migrate }` step (and bump SCHEMA_VERSION) only for a real shape change.
 */
export const LADDER: Migration[] = [];

/**
 * The version assumed for a tree that carries NO meta.schema_version at all (predates
 * the field entirely). FROZEN at the version in which versioning was introduced — do
 * NOT advance it when SCHEMA_VERSION bumps, or versionless saves would skip the
 * migrations they actually need.
 */
const VERSIONLESS_BASELINE = '2.0';

function storedVersion(raw: any): string {
  const v = raw?.meta?.schema_version;
  return typeof v === 'string' ? v : VERSIONLESS_BASELINE;
}

/**
 * Replay the migration ladder over a raw dungeon tree, then stamp the version reached.
 * Pure: never mutates `raw`, never throws (the empty-ladder path is a version-stamp
 * only). `ladder` is injectable so the seam can be tested with a synthetic ladder
 * without touching the real (empty) one.
 */
export function migrateDungeon(raw: unknown, ladder: Migration[] = LADDER): unknown {
  if (raw === null || typeof raw !== 'object') return raw;
  let tree: any = raw;
  let version = storedVersion(tree);

  // Each step advances the version by one hop. Bounded by ladder length to defend
  // against a malformed cyclic ladder — this must never throw out of loadDungeon.
  for (let guard = 0; guard <= ladder.length; guard++) {
    const step = ladder.find(s => s.from === version);
    if (!step) break;
    tree = step.migrate(tree);
    version = step.to;
  }

  // Stamp the reached version so the tree self-describes going forward, WITHOUT
  // mutating the caller's object (loadDungeon passes the live store tree). A save
  // newer than the ladder knows about matches no step and is stamped back unchanged —
  // we never silently downgrade it.
  const meta = tree && typeof tree.meta === 'object' && tree.meta !== null ? tree.meta : {};
  return { ...tree, meta: { ...meta, schema_version: version } };
}
