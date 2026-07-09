import { describe, expect, it } from 'vitest';
import { type Migration, migrateDungeon } from '../src/migrate.js';
import { DungeonSchema, ROOT_KEY, SCHEMA_VERSION } from '../src/schema.js';
import { makeStore, readDungeon } from '../src/store.js';

describe('migrateDungeon — the version seam (§2)', () => {
  it('(a) stamps a versionless raw tree to the current version, leaving everything else untouched', () => {
    const raw = { meta: { turn: 3, depth: 2 }, player: { name: 'Vex' }, inventory: [{ id: 'x' }] };
    const out = migrateDungeon(raw) as any;
    expect(out.meta.schema_version).toBe(SCHEMA_VERSION);
    expect(out.meta.turn).toBe(3); // other meta fields preserved
    expect(out.meta.depth).toBe(2);
    expect(out.player).toEqual({ name: 'Vex' });
    expect(out.inventory).toEqual([{ id: 'x' }]);
  });

  it('creates a meta block when a tree has none, without touching the rest', () => {
    const out = migrateDungeon({ player: {} }) as any;
    expect(out.meta.schema_version).toBe(SCHEMA_VERSION);
    expect(out.player).toEqual({});
  });

  it('does not mutate the caller tree (empty-ladder fast path is non-destructive)', () => {
    const raw: any = { meta: { turn: 1 } };
    migrateDungeon(raw);
    expect(raw.meta.schema_version).toBeUndefined(); // original untouched
  });

  it('passes through non-object input unchanged', () => {
    expect(migrateDungeon(null)).toBeNull();
    expect(migrateDungeon(undefined)).toBeUndefined();
    expect(migrateDungeon(42)).toBe(42);
  });

  it('(b) replays a synthetic ladder in order and skips already-applied steps', () => {
    const ladder: Migration[] = [
      { from: '2.0', to: '2.1', migrate: (r: any) => ({ ...r, steps: [...(r.steps ?? []), 'a'] }) },
      { from: '2.1', to: '2.2', migrate: (r: any) => ({ ...r, steps: [...(r.steps ?? []), 'b'] }) },
    ];

    // A 2.0 save replays both hops, in order, and is stamped the terminal version.
    const fromV20 = migrateDungeon({ meta: { schema_version: '2.0' } }, ladder) as any;
    expect(fromV20.steps).toEqual(['a', 'b']);
    expect(fromV20.meta.schema_version).toBe('2.2');

    // A 2.1 save skips the already-applied first step.
    const fromV21 = migrateDungeon({ meta: { schema_version: '2.1' } }, ladder) as any;
    expect(fromV21.steps).toEqual(['b']);
    expect(fromV21.meta.schema_version).toBe('2.2');

    // A save already at the terminal version is stamped, unchanged.
    const fromV22 = migrateDungeon({ meta: { schema_version: '2.2' } }, ladder) as any;
    expect(fromV22.steps).toBeUndefined();
    expect(fromV22.meta.schema_version).toBe('2.2');
  });

  it('stamps a future/unknown version back unchanged — never silently downgrades', () => {
    const ladder: Migration[] = [{ from: '2.0', to: '2.1', migrate: (r: any) => r }];
    const out = migrateDungeon({ meta: { schema_version: '9.9' } }, ladder) as any;
    expect(out.meta.schema_version).toBe('9.9'); // no matching step, left as-is
  });

  it('is bounded against a malformed cyclic ladder (never hangs)', () => {
    const cyclic: Migration[] = [
      { from: '2.0', to: '2.1', migrate: (r: any) => r },
      { from: '2.1', to: '2.0', migrate: (r: any) => r }, // loops back
    ];
    // Terminates via the iteration guard rather than spinning forever.
    expect(() => migrateDungeon({ meta: { schema_version: '2.0' } }, cyclic)).not.toThrow();
  });

  it('(c) round-trip: readDungeon on a versionless fixture parses clean under the current schema', () => {
    // A pre-versioning save: valid dungeon shape, but no meta.schema_version.
    const fixture = DungeonSchema.parse({ player: { name: 'Vex', hp: { cur: 8, max: 12 } } }) as any;
    delete fixture.meta.schema_version;

    const store = makeStore(
      () => ({ [ROOT_KEY]: fixture }),
      () => {},
    );
    const d = readDungeon(store);
    expect(d.meta.schema_version).toBe(SCHEMA_VERSION); // stamped by the migration
    expect(d.player.name).toBe('Vex');
    expect(d.player.hp).toEqual({ cur: 8, max: 12 });
  });
});
