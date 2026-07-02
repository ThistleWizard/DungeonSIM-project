/**
 * cabinet.ts — M9 "The Cabinet": the full-screen Gold Box shell (design: DungeonState-M9-spec.md).
 * Same two-layer split as `display.ts`: a PURE `renderCabinet` (unit-testable, drives the
 * standalone mockup) here; the ST-DOM glue (`bootstrapCabinet` — rehoming `#sheld`, the
 * toggle, the fail-safes) is Phase B and lives below it when built.
 *
 * Layout (user-chosen "Authentic Gold Box", map-forward rev): left column = scene viewport
 * over the text log; right rail = the AUTOMAP on top (full pane, with zoom + a depth
 * selector for reviewing earlier floors) over a tabbed Character/Inventory pane (Spellbook
 * tab reserved for the §13 layer); full-width `>` input row at the bottom. Every pane is a
 * `panel()` frame filled by an EXISTING pure renderer — the shell adds no new state reads,
 * so it can never disagree with the tiles it reuses.
 *
 * VIEW state (which tab, map zoom, viewed depth) lives in `CabinetOptions`, owned by
 * whoever drives the render (the mockup harness now, `bootstrapCabinet` in Phase B) —
 * exactly the M8 `activeTab` pattern. It is NOT dungeon state: it never persists, never
 * rewinds, and resets to follow-the-player each fresh mount.
 *
 * Interactive hooks the driver wires (all data-attributes, no inline handlers):
 *   - `[data-cabinet-chat-slot]`  — bootstrap moves ST's `#sheld` (chat) in here.
 *   - `[data-cabinet-input-slot]` — bootstrap moves ST's `#form_sheld` in here; the pure
 *     render ships a non-functional lookalike input so the mockup shows the final look.
 *   - `[data-cabinet-exit]`       — the always-visible escape hatch (bootstrap wires it).
 *   - `[data-cab-tab="…"]`        — rail tab buttons + tiles (class-swap, no re-render).
 *   - `[data-map-zoom="in|out|fit"]` / `[data-map-depth]` — map controls (re-render with
 *     new opts; zoom also live-applies via the `--ds-map-zoom` CSS var on the wrap).
 */
import { renderViewport } from './display.js';
import { renderMap } from './map.js';
import { renderInventory, renderSheet } from './sheet.js';
import { type Dungeon } from './schema.js';
import { PALETTE as C, esc, panel, FONT_FAMILY } from './style.js';

/**
 * Scoped chrome for the shell. The ROOT's positioning (fixed, full-viewport, z-index) is
 * bootstrap's job — this styles only the INSIDE, so the same markup fills the mockup page
 * and the ST overlay identically. The `!important`s exist to relax inline styles on the
 * reused renderers (panel max-width caps, the viewport's 4:3 aspect) that are right for a
 * narrow dock but wrong for dedicated grid cells.
 */
const CABINET_STYLE =
  `<style>` +
  `.ds-cabinet{height:100%;display:flex;flex-direction:column;gap:8px;padding:10px;` +
  `background:${C.bg};color:${C.text};font-family:${FONT_FAMILY}}` +
  `.ds-cabinet,.ds-cabinet *{box-sizing:border-box}` +
  `.ds-cab-main{flex:1;display:flex;gap:8px;min-height:0}` +
  `.ds-cab-left{flex:62;display:flex;flex-direction:column;gap:8px;min-width:0}` +
  `.ds-cab-rail{flex:38;display:flex;flex-direction:column;gap:8px;min-width:0}` +
  `.ds-cab-pane{min-height:0;display:flex;flex-direction:column}` +
  // Every direct pane child is a panel() card: uncap its width and FLEX it to the pane
  // (percentage heights don't resolve inside flex-sized parents; flex sizing does). The
  // frame's overflow:hidden + body overflow:auto then scroll long content instead of
  // painting over the pane below.
  `.ds-cab-pane>div{max-width:none!important;flex:1;min-height:0;width:100%}` +
  // The panel body (frame = title + body) becomes a flex column so fill-children (the
  // scene, the map SVG, the chat slot) can flex to the full body height.
  `.ds-cab-pane>div>div:last-child{display:flex;flex-direction:column}` +
  // The viewport scene is 4:3 in the dock; in a dedicated cell it fills the pane instead.
  `.ds-cab-pane [data-viewport]{aspect-ratio:auto!important;flex:1;min-height:0}` +
  // Map controls strip: depth selector left, zoom cluster right.
  `.ds-cab-mapbar{flex:0 0 auto;display:flex;align-items:center;gap:6px;padding:0 0 8px}` +
  `.ds-cab-mapbar select{background:${C.bg};color:${C.text};border:1px solid ${C.stroke};` +
  `border-radius:2px;padding:3px 6px;font-family:${FONT_FAMILY};font-size:11px}` +
  `.ds-cab-mapbar button{background:${C.frameDk};color:${C.amber};cursor:pointer;` +
  `border:1px solid ${C.stroke};border-radius:2px;padding:3px 8px;` +
  `font-family:${FONT_FAMILY};font-size:11px}` +
  `.ds-cab-mapbar .ds-cab-mapspacer{flex:1}` +
  // The map scroll-window: at zoom 1 the SVG letterboxes to fit (width+height 100% +
  // preserveAspectRatio=meet); zoomed, it grows past the window and pans by scrolling.
  `.ds-cab-mapwrap{flex:1;min-height:0;overflow:auto}` +
  `.ds-cab-mapwrap svg{width:calc(100% * var(--ds-map-zoom,1));` +
  `height:calc(100% * var(--ds-map-zoom,1));max-width:none!important;display:block}` +
  // Rail tabs (Character / Inventory / Spellbook-stub): same class-swap pattern as M8.
  // (.ds-cabinet prefix out-specifies the .ds-cab-pane>div stretch rule above.)
  `.ds-cabinet .ds-cab-tabs{flex:0 0 auto;display:flex;gap:4px;padding:0 0 8px}` +
  `.ds-cab-tab{flex:1;background:${C.panel};color:${C.text};border:1px solid ${C.stroke};` +
  `border-radius:2px;padding:5px 4px;font-family:${FONT_FAMILY};font-size:11px;` +
  `letter-spacing:1px;cursor:pointer;text-transform:uppercase}` +
  `.ds-cab-tab.ds-active{color:${C.amber};border-color:${C.amber}}` +
  `.ds-cab-tab[disabled]{color:${C.dim};cursor:default}` +
  `.ds-cab-tile{display:none;flex:1;min-height:0;flex-direction:column}` +
  `.ds-cab-tile.ds-active{display:flex}` +
  `.ds-cab-tile>div{max-width:none!important;flex:1;min-height:0;width:100%}` +
  // Pane proportions (left: scene over log; rail: big map over the tabbed pane).
  `.ds-cab-viewport{flex:44}.ds-cab-chat{flex:56}` +
  `.ds-cab-map{flex:56}.ds-cab-tabbed{flex:44}` +
  // The chat slot fills its frame; whatever lands inside (mockup prose or ST's #sheld) scrolls.
  `.ds-cabinet [data-cabinet-chat-slot]{flex:1;min-height:0;overflow:auto}` +
  // Input row: a beveled gold bar with the classic `>` prompt and the escape hatch.
  `.ds-cab-input{flex:0 0 auto;display:flex;align-items:center;gap:8px;padding:6px 10px;` +
  `background:${C.panel};border:2px solid ${C.stroke};border-radius:2px;` +
  `box-shadow:inset 2px 2px 0 ${C.frameLt},inset -2px -2px 0 ${C.frameDk}}` +
  `.ds-cab-prompt{color:${C.amber};font-weight:bold;font-size:16px}` +
  `.ds-cabinet [data-cabinet-input-slot]{flex:1;min-width:0;display:flex}` +
  `.ds-cab-fakein{flex:1;background:${C.bg};color:${C.text};border:1px solid ${C.frameDk};` +
  `border-radius:2px;padding:6px 8px;font-family:${FONT_FAMILY};font-size:14px;outline:none}` +
  `.ds-cabinet [data-cabinet-exit]{background:${C.frameDk};color:${C.amber};cursor:pointer;` +
  `border:1px solid ${C.stroke};border-radius:2px;padding:6px 10px;` +
  `font-family:${FONT_FAMILY};font-size:12px;letter-spacing:1px}` +
  `</style>`;

/** One framed pane: a flex-sized wrapper around a panel() card (or a prebuilt card). */
function pane(cls: string, card: string): string {
  return `<div class="ds-cab-pane ${cls}">${card}</div>`;
}

/** The rail tabs. Spellbook is a reserved stub until the §13 spell layer merges. */
const CAB_TABS = [
  { id: 'character', label: 'Character' },
  { id: 'inventory', label: 'Items' },
] as const;
export type CabinetTabId = (typeof CAB_TABS)[number]['id'];

export interface CabinetOptions {
  /** Active rail tab. Default 'character'. */
  activeTab?: CabinetTabId;
  /** Dungeon depth the map shows; undefined/null = follow the player's floor. */
  mapDepth?: number | null;
  /** Map zoom factor, 1 = fit-to-pane. Clamped to [1, 4]. */
  mapZoom?: number;
}

/** Every floor the player has rooms on (sorted) — the depth selector's option list. */
function knownDepths(d: Dungeon): number[] {
  const s = new Set<number>();
  for (const r of Object.values(d.rooms ?? {})) s.add(r.depth ?? 1);
  return [...s].sort((a, b) => a - b);
}

/**
 * Render the full-screen shell's inner HTML from current state + view options. Pure +
 * deterministic. The chat/input slots are empty frames — the mockup fills them with
 * stand-ins; the ST bootstrap rehomes the real `#sheld` / `#form_sheld` into them.
 */
export function renderCabinet(d: Dungeon, opts: CabinetOptions = {}): string {
  const viewport = renderViewport(d); // already a fill panel with the sprite slot
  const chat = panel('Adventure', `<div data-cabinet-chat-slot></div>`, { fill: true, maxWidth: null });

  // ---- the map pane: depth selector + zoom cluster over the scrollable map window ----
  const playerDepth = d.rooms?.[d.player.location]?.depth ?? d.meta.depth;
  const shownDepth = opts.mapDepth ?? playerDepth;
  const zoom = Math.min(4, Math.max(1, opts.mapZoom ?? 1));
  const depthOptions = (knownDepths(d).length ? knownDepths(d) : [playerDepth])
    .map(
      dep =>
        `<option value="${dep}"${dep === shownDepth ? ' selected' : ''}>` +
        `Depth ${dep}${dep === playerDepth ? ' — you' : ''}</option>`,
    )
    .join('');
  const mapBar =
    `<div class="ds-cab-mapbar">` +
    `<select data-map-depth title="View another floor">${depthOptions}</select>` +
    `<span class="ds-cab-mapspacer"></span>` +
    `<button data-map-zoom="out" title="Zoom out">&minus;</button>` +
    `<button data-map-zoom="fit" title="Fit to window">FIT</button>` +
    `<button data-map-zoom="in" title="Zoom in">+</button>` +
    `</div>`;
  const mapWrap =
    `<div class="ds-cab-mapwrap" style="--ds-map-zoom:${zoom}">` +
    renderMap(d.rooms, d.player.location, shownDepth) +
    `</div>`;
  const map = panel('Map', mapBar + mapWrap, { fill: true, maxWidth: null });

  // ---- the tabbed pane: Character / Items (+ the reserved Spellbook stub) ----
  const active: CabinetTabId = opts.activeTab ?? 'character';
  const tiles: Record<CabinetTabId, string> = {
    character: renderSheet(d),
    inventory: renderInventory(d),
  };
  const tabBar =
    `<div class="ds-cab-tabs">` +
    CAB_TABS.map(
      t =>
        `<button class="ds-cab-tab${t.id === active ? ' ds-active' : ''}" data-cab-tab="${t.id}">${t.label}</button>`,
    ).join('') +
    `<button class="ds-cab-tab" disabled title="Reserved for the spell layer">Spells</button>` +
    `</div>`;
  const tabbed =
    tabBar +
    CAB_TABS.map(
      t => `<div class="ds-cab-tile${t.id === active ? ' ds-active' : ''}" data-cab-tab="${t.id}">${tiles[t.id]}</div>`,
    ).join('');

  const main =
    `<div class="ds-cab-main">` +
    `<div class="ds-cab-left">` +
    pane('ds-cab-viewport', viewport) +
    pane('ds-cab-chat', chat) +
    `</div>` +
    `<div class="ds-cab-rail">` +
    pane('ds-cab-map', map) +
    pane('ds-cab-tabbed', tabbed) +
    `</div>` +
    `</div>`;

  const input =
    `<div class="ds-cab-input">` +
    `<span class="ds-cab-prompt">&gt;</span>` +
    `<div data-cabinet-input-slot>` +
    `<input class="ds-cab-fakein" placeholder="${esc('What do you do?')}" />` +
    `</div>` +
    `<button data-cabinet-exit title="Return to normal chat">EXIT</button>` +
    `</div>`;

  return CABINET_STYLE + main + input;
}
