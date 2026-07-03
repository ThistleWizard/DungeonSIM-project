/**
 * mobile.test.ts — the mobile drawer/tab shell (DungeonState-mobile-shell-design.md).
 * The ST-DOM wiring (in-flow strip/bar insertion, drawer overlay, reconciler) is the guarded
 * `bootstrapMobile` — spike-verified, like the M9 cabinet's. Here we test the PURE layer:
 * `renderMobileShell` (all regions + panes render from state, view state honoured, malformed
 * state can't crash the shell) and `createShellWish` (the shared adaptive-mount wish).
 */
import { describe, expect, it } from 'vitest';
import { createShellWish, renderMobileShell, SHELL_WISH_KEY } from '../src/mobile.js';
import { DungeonSchema } from '../src/schema.js';

function world() {
  return DungeonSchema.parse({
    meta: { depth: 1 },
    light: { source: 'Torch', ticks_remaining: 30 },
    player: { name: 'Bramble', class: 'Cleric', location: 'R01', hp: { cur: 9, max: 16 } },
    rooms: {
      R01: { id: 'R01', name: 'Entry Hall', depth: 1, exits: {} },
    },
    inventory: [{ id: 'mace', name: 'Iron Mace', equipped: true }],
  });
}

describe('renderMobileShell (pure)', () => {
  const html = renderMobileShell(world());

  it('emits the three shell regions: strip, drawer, bar', () => {
    expect(html).toContain('data-mob-strip');
    expect(html).toContain('data-mob-drawer');
    expect(html).toContain('data-mob-bar');
  });

  it('assembles all three drawer panes from state (always rendered — tab switch is a class swap)', () => {
    expect(html).toContain('<svg '); // automap
    expect(html).toContain('Bramble'); // character sheet
    expect(html).toContain('9 / 16'); // sheet HP
    expect(html).toContain('Iron Mace'); // inventory
  });

  it('reuses renderViewport in the strip (M7 hooks survive the reshape)', () => {
    expect(html).toContain('data-viewport'); // the scene window
    expect(html).toContain('data-sprite-slot'); // fillSprites targets this
    expect(html).toContain('Entry Hall'); // lit room caption
  });

  it('rests with no drawer open by default, and honours activeDrawer', () => {
    // Resting: the drawer element is closed and no tab is active (class checks, not raw
    // substrings — the embedded <style> legitimately mentions .ds-open/.ds-active rules).
    expect(html).not.toMatch(/data-mob-drawer[^>]*class="[^"]*ds-open/);
    expect(html).not.toMatch(/class="[^"]*ds-active/);
    const onMap = renderMobileShell(world(), { activeDrawer: 'map' });
    expect(onMap).toMatch(/data-mob-drawer[^>]*class="[^"]*ds-open/);
    expect(onMap).toMatch(/class="[^"]*ds-active[^"]*" data-mob-tab="map"/);
    expect(onMap).not.toMatch(/ds-active[^"]*" data-mob-tab="character"/);
    const onChar = renderMobileShell(world(), { activeDrawer: 'character' });
    expect(onChar).toMatch(/class="[^"]*ds-active[^"]*" data-mob-tab="character"/);
  });

  it('offers three >=44px tabs and a drawer close affordance', () => {
    expect(html.match(/data-mob-tab="/g)?.length).toBeGreaterThanOrEqual(6); // 3 tab buttons + 3 tiles
    for (const id of ['map', 'character', 'inventory']) expect(html).toContain(`data-mob-tab="${id}"`);
    expect(html).toContain('data-mob-close'); // the ✕
    expect(html).toContain('min-height:44px'); // tap-target track applied to the shell chrome
  });

  it('shows the faced mob in the strip during combat', () => {
    const d = DungeonSchema.parse({
      light: { source: 'Torch', ticks_remaining: 30 },
      combat: {
        active: true,
        mobs: [{ id: 'g1', type: 'goblin', name: 'Goblin Skirmisher', hp_cur: 5, hp_max: 8, sprite: 'pack:goblin_01' }],
      },
    });
    const inCombat = renderMobileShell(d);
    expect(inCombat).toContain('Goblin Skirmisher');
    expect(inCombat).toContain('data-sprite-ref="pack:goblin_01"');
  });

  it('conceals the strip scene in darkness (M8 light rules ride along)', () => {
    expect(renderMobileShell(DungeonSchema.parse({ player: { location: 'R01' } }))).toContain('You stand in darkness.');
  });

  it('is deterministic', () => {
    expect(renderMobileShell(world())).toBe(renderMobileShell(world()));
  });

  it('does NOT throw on empty state (fresh chat before chargen)', () => {
    expect(() => renderMobileShell(DungeonSchema.parse({}))).not.toThrow();
  });

  // Real stored state that failed schema validation but was kept as-is (the applier tolerates
  // it; every renderer must too). Same failure shape as the live M8 bug: malformed combat mob.
  it('does NOT throw on malformed state that bypassed the schema', () => {
    const d = {
      light: { source: 'Torch', ticks_remaining: 10 },
      player: { location: 'R01', hp: { cur: 6, max: 6 }, stats: {}, skills: {}, conditions: [] },
      rooms: { R01: { id: 'R01', name: 'Hall', depth: 1, exits: {}, contents: [] } },
      inventory: [],
      meta: { turn: 1, depth: 1 },
      combat: { active: true, mobs: [{ id: 'g1', type: 'goblin', hp_cur: 5, hp_max: 8, status: [] }] },
    } as any;
    expect(() => renderMobileShell(d)).not.toThrow();
    expect(renderMobileShell(d)).toContain('goblin'); // strip falls back to the mob type
  });

  // The restyle's double-quoted-font lesson, guarded here too: inline style attributes must
  // survive intact end-to-end.
  it('keeps panel frame style attributes intact (no double-quoted font names)', () => {
    expect(html).not.toContain('"Silkscreen');
    expect(html).toMatch(/style="[^"]*font-family:[^"]*overflow:hidden[^"]*"/);
  });
});

describe('createShellWish (the shared adaptive-mount wish)', () => {
  function fakeStorage(init: Record<string, string> = {}) {
    const m = new Map(Object.entries(init));
    return {
      getItem: (k: string) => (m.has(k) ? m.get(k)! : null),
      setItem: (k: string, v: string) => void m.set(k, v),
    };
  }

  it('defaults OFF (§14) and persists set() to its key', () => {
    const ls = fakeStorage();
    const wish = createShellWish(ls);
    expect(wish.get()).toBe(false);
    wish.set(true);
    expect(wish.get()).toBe(true);
    expect(ls.getItem(SHELL_WISH_KEY)).toBe('1');
    wish.set(false);
    expect(ls.getItem(SHELL_WISH_KEY)).toBe('0');
  });

  it('migrates a legacy ds-cabinet-on=1 on first read (the M9 sticky pref carries over)', () => {
    const ls = fakeStorage({ 'ds-cabinet-on': '1' });
    expect(createShellWish(ls).get()).toBe(true);
    // But an explicit shell key wins over the legacy one.
    const ls2 = fakeStorage({ 'ds-cabinet-on': '1', [SHELL_WISH_KEY]: '0' });
    expect(createShellWish(ls2).get()).toBe(false);
  });

  it('notifies subscribers on change (both mount reconcilers hang off this)', () => {
    const wish = createShellWish(fakeStorage());
    const seen: boolean[] = [];
    wish.onChange(v => seen.push(v));
    wish.set(true);
    wish.set(false);
    expect(seen).toEqual([true, false]);
  });

  it('survives a missing/throwing localStorage (session-only wish)', () => {
    const wish = createShellWish(undefined);
    expect(wish.get()).toBe(false);
    wish.set(true);
    expect(wish.get()).toBe(true);
    const throwing = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('denied');
      },
    };
    const w2 = createShellWish(throwing as any);
    expect(w2.get()).toBe(false);
    expect(() => w2.set(true)).not.toThrow();
    expect(w2.get()).toBe(true);
  });

  it('a subscriber that throws cannot break set()', () => {
    const wish = createShellWish(fakeStorage());
    wish.onChange(() => {
      throw new Error('bad listener');
    });
    expect(() => wish.set(true)).not.toThrow();
    expect(wish.get()).toBe(true);
  });
});
