/**
 * cabinet.test.ts — M9 "The Cabinet" full-screen shell. The ST-DOM wiring (rehoming
 * `#sheld`, the toggle, fail-safes) is the guarded Phase-B bootstrap; here we test the
 * PURE `renderCabinet`: all panes render from state, the rehoming slots + escape hatch
 * are present, and malformed state can't crash the shell.
 */
import { describe, expect, it } from 'vitest';
import { renderCabinet } from '../src/cabinet.js';
import { DungeonSchema } from '../src/schema.js';

function world() {
  return DungeonSchema.parse({
    meta: { depth: 1 },
    light: { source: 'Torch', ticks_remaining: 30 },
    player: { name: 'Bramble', class: 'Cleric', location: 'R01', hp: { cur: 9, max: 16 } },
    rooms: {
      R01: { id: 'R01', name: 'Entry Hall', depth: 1, exits: {} },
      R02: { id: 'R02', name: 'Lower Vault', depth: 2, exits: {} }, // a second floor for the depth selector
    },
    inventory: [{ id: 'mace', name: 'Iron Mace', equipped: true }],
  });
}

describe('renderCabinet (M9)', () => {
  const html = renderCabinet(world());

  it('assembles all four data panes from state', () => {
    expect(html).toContain('Viewport'); // scene window panel title
    expect(html).toContain('Entry Hall'); // lit room caption in the scene
    expect(html).toContain('<svg '); // automap
    expect(html).toContain('Bramble'); // character sheet
    expect(html).toContain('9 / 16'); // sheet HP
    expect(html).toContain('Iron Mace'); // inventory
  });

  it('emits the shell chrome: scoped style, left column, right rail, input row', () => {
    expect(html).toContain('.ds-cabinet');
    expect(html).toContain('class="ds-cab-main"');
    expect(html).toContain('class="ds-cab-left"');
    expect(html).toContain('class="ds-cab-rail"');
    expect(html).toContain('class="ds-cab-input"');
    expect(html.match(/class="ds-cab-pane /g)?.length).toBe(4); // viewport, chat, map, tabbed
  });

  it('puts Character/Items in rail tabs (character active by default, Spells reserved)', () => {
    expect(html).toMatch(/class="ds-cab-tab ds-active" data-cab-tab="character"/);
    expect(html).toMatch(/class="ds-cab-tile ds-active" data-cab-tab="character"/);
    expect(html).toMatch(/class="ds-cab-tab" data-cab-tab="inventory"/);
    expect(html).toContain('disabled title="Reserved for the spell layer"');
    const onItems = renderCabinet(world(), { activeTab: 'inventory' });
    expect(onItems).toMatch(/class="ds-cab-tab ds-active" data-cab-tab="inventory"/);
    expect(onItems).not.toMatch(/class="ds-cab-tab ds-active" data-cab-tab="character"/);
    // Both tiles are always rendered — tab switching is a class swap, not a re-render.
    expect(html).toContain('Bramble');
    expect(html).toContain('Iron Mace');
  });

  it('renders the map with depth + zoom controls, following the player by default', () => {
    expect(html).toContain('data-map-depth');
    expect(html).toContain('<option value="1" selected>Depth 1 — you</option>');
    expect(html).toContain('<option value="2">Depth 2</option>');
    for (const mode of ['in', 'out', 'fit']) expect(html).toContain(`data-map-zoom="${mode}"`);
    expect(html).toContain('--ds-map-zoom:1'); // fit by default
    expect(html).toContain('data-depth="1"'); // the SVG draws the player's floor
  });

  it('shows a viewed (non-player) floor and clamps zoom', () => {
    const away = renderCabinet(world(), { mapDepth: 2, mapZoom: 99 });
    expect(away).toContain('data-depth="2"'); // the SVG draws the selected floor
    expect(away).toContain('<option value="2" selected>Depth 2</option>');
    expect(away).toContain('<option value="1">Depth 1 — you</option>'); // player marker stays honest
    expect(away).toContain('--ds-map-zoom:4'); // clamped to max
    expect(renderCabinet(world(), { mapZoom: 0.1 })).toContain('--ds-map-zoom:1'); // clamped to fit
  });

  it('leaves the ST rehoming slots and the escape hatch', () => {
    expect(html).toContain('data-cabinet-chat-slot'); // #sheld lands here
    expect(html).toContain('data-cabinet-input-slot'); // #form_sheld lands here
    expect(html).toContain('data-cabinet-exit'); // always-visible way out
    expect(html).toContain('data-sprite-slot'); // viewport keeps the M7 hook
  });

  it('is deterministic', () => {
    expect(renderCabinet(world())).toBe(renderCabinet(world()));
  });

  // Regression: a double quote interpolated into an inline style attribute (the restyle's
  // `"Silkscreen"` in FONT_FAMILY) terminates the attribute early and silently strips every
  // declaration after it — the panel frames lost display:flex/overflow:hidden and the whole
  // shell layout collapsed (caught by the mockup screenshot, invisible to string tests
  // unless asserted). Font names in inline styles must be single-quoted.
  it('keeps panel frame style attributes intact (no double-quoted font names)', () => {
    expect(html).not.toContain('"Silkscreen'); // the artifact that broke the attribute
    // A frame attribute must survive from its font-family through to overflow:hidden.
    expect(html).toMatch(/style="[^"]*font-family:[^"]*overflow:hidden[^"]*"/);
  });

  it('renders the faced mob in the viewport pane during combat', () => {
    const d = DungeonSchema.parse({
      light: { source: 'Torch', ticks_remaining: 30 },
      player: { name: 'Tam', location: 'R01', hp: { cur: 6, max: 6 } },
      rooms: { R01: { id: 'R01', name: 'Hall', depth: 1, exits: {} } },
      combat: {
        active: true,
        mobs: [{ id: 'g1', type: 'goblin', name: 'Goblin Skirmisher', hp_cur: 5, hp_max: 8, sprite: 'pack:goblin_01' }],
      },
    });
    const html = renderCabinet(d);
    expect(html).toContain('Goblin Skirmisher');
    expect(html).toContain('data-sprite-ref="pack:goblin_01"');
  });

  it('does NOT throw on empty/dark state (fresh chat before chargen)', () => {
    const empty = DungeonSchema.parse({});
    expect(() => renderCabinet(empty)).not.toThrow();
    expect(renderCabinet(empty)).toContain('You stand in darkness.');
  });

  // Real stored state that failed schema validation but was kept as-is (the applier
  // tolerates it; every renderer must too — a crash here would blank the whole shell).
  // Same failure shape as the live M8 bug: a malformed combat mob, missing name/status.
  it('does NOT throw on malformed state that bypassed the schema', () => {
    const d = {
      light: { source: 'Torch', ticks_remaining: 10 },
      player: {
        name: 'Tam',
        class: 'Rogue',
        level: 1,
        location: 'R01',
        hp: { cur: 6, max: 6 },
        defense: 10,
        stats: {},
        skills: {},
        conditions: [],
      },
      rooms: { R01: { id: 'R01', name: 'Hall', depth: 1, exits: {}, contents: [] } },
      inventory: [],
      meta: { turn: 1, depth: 1 },
      combat: { active: true, mobs: [{ id: 'g1', type: 'goblin', hp_cur: 5, hp_max: 8, status: [] }] },
    } as any;
    expect(() => renderCabinet(d)).not.toThrow();
    expect(renderCabinet(d)).toContain('goblin'); // viewport falls back to the mob type
  });
});
