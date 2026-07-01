/**
 * cabinet.ts — M9 "The Cabinet": the full-screen Gold Box shell (design: DungeonState-M9-spec.md).
 * Same two-layer split as `display.ts`: a PURE `renderCabinet` (unit-testable, drives the
 * standalone mockup) here; the ST-DOM glue (`bootstrapCabinet` — rehoming `#sheld`, the
 * toggle, the fail-safes) is Phase B and lives below it when built.
 *
 * Layout (user-chosen "Authentic Gold Box"): left column = scene viewport over the text
 * log; right rail = character / inventory / map stacked; full-width `>` input row at the
 * bottom. Every pane is a `panel()` frame filled by an EXISTING pure renderer — the shell
 * adds no new state reads, so it can never disagree with the tiles it reuses.
 *
 * Two slots are left for the ST rehoming (and filled with stand-ins by the mockup):
 *   - `[data-cabinet-chat-slot]`  — bootstrap moves ST's `#sheld` (chat) in here.
 *   - `[data-cabinet-input-slot]` — bootstrap moves ST's `#form_sheld` in here; the pure
 *     render ships a non-functional lookalike input so the mockup shows the final look.
 *   - `[data-cabinet-exit]`       — the always-visible escape hatch (bootstrap wires it).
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
  // The automap letterboxes into its pane (preserveAspectRatio=meet does the fitting).
  `.ds-cab-map svg{flex:1;min-height:0;width:100%;max-width:none!important}` +
  // Pane proportions (left: scene over log; rail: char/inv/map).
  `.ds-cab-viewport{flex:44}.ds-cab-chat{flex:56}` +
  `.ds-cab-char{flex:40}.ds-cab-inv{flex:25}.ds-cab-map{flex:35}` +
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

/**
 * Render the full-screen shell's inner HTML from current state. Pure + deterministic.
 * The chat/input slots are empty frames — the mockup fills them with stand-ins; the ST
 * bootstrap rehomes the real `#sheld` / `#form_sheld` into them.
 */
export function renderCabinet(d: Dungeon): string {
  const viewport = renderViewport(d); // already a fill panel with the sprite slot
  const chat = panel('Adventure', `<div data-cabinet-chat-slot></div>`, { fill: true, maxWidth: null });
  const character = renderSheet(d);
  const inventory = renderInventory(d);
  const map = panel('Map', renderMap(d.rooms, d.player.location, d.rooms?.[d.player.location]?.depth ?? d.meta.depth), {
    fill: true,
    maxWidth: null,
  });

  const main =
    `<div class="ds-cab-main">` +
    `<div class="ds-cab-left">` +
    pane('ds-cab-viewport', viewport) +
    pane('ds-cab-chat', chat) +
    `</div>` +
    `<div class="ds-cab-rail">` +
    pane('ds-cab-char', character) +
    pane('ds-cab-inv', inventory) +
    pane('ds-cab-map', map) +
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
