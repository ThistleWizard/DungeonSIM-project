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
import { tavernButtonHost, type ButtonHost } from './buttons.js';
import { injectStyleOnce, renderViewport, type DisplayHandle } from './display.js';
import type { ShellWish } from './mobile.js'; // type-only: no runtime cycle (mobile.ts imports our breakpoint)
import { renderMap } from './map.js';
import { renderInventory, renderSheet } from './sheet.js';
import { type Dungeon } from './schema.js';
import { readDungeon, type VariableStore } from './store.js';
import { PALETTE as C, esc, panel, FONT_FAMILY, FONT_IMPORT_CSS } from './style.js';
import { fillSprites } from './sprites.js';
import { DEFAULT_PACK, type SpritePack } from './pack.js';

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

// ---------- bootstrap (SillyTavern only): rehome #sheld into the shell ----------
//
// The one place the project touches ST's DOM STRUCTURE (spec: DungeonState-M9-spec.md).
// Chosen approach: REPARENT, not mirror — move `#sheld` (ST's chat + its native input,
// which keeps streaming/swipes/edits/slash-autocomplete working, ST none the wiser) into
// the shell's chat slot, and `#form_sheld` into the full-width input row. Comment markers
// remember the original spots so disengage restores ST pixel-perfect. Hard requirements
// (all enforced here): toggle DEFAULT OFF; desktop-only (≥1024px, auto-disengage below);
// fail-safe (missing nodes ⇒ warn + refuse, errors ⇒ restore — never a broken chat);
// zero engine coupling (this file reads state, it never writes it).

const CAB_ROOT_ID = 'ds-cabinet-root';
const CAB_POS_STYLE_ID = 'ds-cabinet-pos';
const CAB_ON_KEY = 'ds-cabinet-on';
/** Below this parent-window width the shell refuses to engage (§spec req 2). */
export const CABINET_BREAKPOINT = 1024;
const CAB_ZOOM_STEP = 1.5;
const CAB_ZOOM_MAX = 4;

/** Root overlay + the scoped overrides that neutralise ST's own #sheld/#chat sizing while
 *  (and only while) the cabinet is on. Everything is keyed off body.ds-cabinet-on, so
 *  toggling the class off re-applies stock ST styling untouched. */
const CABINET_POSITION_CSS =
  `#${CAB_ROOT_ID}{position:fixed;inset:0;z-index:4000;display:none;background:${C.bg}}` +
  `body.ds-cabinet-on #${CAB_ROOT_ID}{display:flex;flex-direction:column}` +
  // #sheld: undo absolute viewport positioning; fill the chat slot instead.
  `body.ds-cabinet-on #sheld{position:static!important;width:100%!important;` +
  `height:100%!important;max-height:none!important;min-width:0!important;margin:0!important}` +
  `body.ds-cabinet-on #chat{max-height:none!important}` +
  // The rehomed native input: fill the row; hide the mockup's lookalike.
  `body.ds-cabinet-on [data-cabinet-input-slot] #form_sheld{margin:0;width:100%}` +
  `body.ds-cabinet-on .ds-cab-fakein{display:none}`;

export interface CabinetHandle {
  /** Re-render the data panes from current state (runtime drives this via onRefresh).
   *  Never touches the chat/input slots — ST's rehomed nodes live there. */
  refresh: () => void;
  /** The user-facing toggle (the script button and /cabinet both call this). */
  toggle: () => void;
  isEngaged: () => boolean;
}

/**
 * Mount the cabinet root, register the "Cabinet" script button + `/cabinet` command, and
 * return a handle for runtime.ts. Self-guarding: returns undefined outside Tavern Helper
 * (Vitest/Node), and every ST-DOM move is fail-safe per the spec.
 */
export function bootstrapCabinet(
  store: VariableStore,
  pack: SpritePack = DEFAULT_PACK,
  warn?: (m: string) => void,
  display?: DisplayHandle,
  wish?: ShellWish,
  buttons?: ButtonHost,
): CabinetHandle | undefined {
  const g = globalThis as any;
  const win: Window | undefined = g.parent;
  const doc: Document | undefined = win?.document;
  if (!doc || !win) return undefined; // not inside Tavern Helper

  injectStyleOnce(doc, 'ds-font', FONT_IMPORT_CSS); // no-op if the display already loaded it
  injectStyleOnce(doc, CAB_POS_STYLE_ID, CABINET_POSITION_CSS);

  let root = doc.getElementById(CAB_ROOT_ID);
  if (!root) {
    root = doc.createElement('div');
    root.id = CAB_ROOT_ID;
    root.className = 'ds-cabinet';
    doc.body.appendChild(root);
  }

  // Session view state (tab/zoom/depth) + engagement state.
  const view: CabinetOptions = {};
  // The on/off intent. When a SHARED wish is passed (the adaptive-mount model: one wish,
  // width-banded across the Cabinet and the mobile shell), it is the single source of
  // truth; otherwise a private legacy wish over the M9 key behaves exactly as before
  // (default OFF, §spec req 1) — the spike and any direct caller see identical semantics.
  const w: ShellWish =
    wish ??
    ((): ShellWish => {
      let cur = g.localStorage?.getItem?.(CAB_ON_KEY) === '1';
      const listeners: Array<(v: boolean) => void> = [];
      return {
        get: () => cur,
        set: (v: boolean): void => {
          if (v === cur) return;
          cur = v;
          try {
            g.localStorage?.setItem?.(CAB_ON_KEY, v ? '1' : '0');
          } catch {
            /* session-only */
          }
          for (const fn of listeners) {
            try {
              fn(v);
            } catch {
              /* ignore */
            }
          }
        },
        onChange: fn => void listeners.push(fn),
      };
    })();
  let engaged = false;
  let sheldMarker: Comment | null = null; // where #sheld came from
  let formMarker: Comment | null = null; // where #form_sheld came from (inside #sheld)

  const isWide = (): boolean => (win.innerWidth ?? 0) >= CABINET_BREAKPOINT;

  const disengage = (): void => {
    try {
      // Restore order matters: #form_sheld back to its marker INSIDE #sheld first (the
      // marker travels with #sheld wherever it is), then #sheld back to its home marker.
      const form = doc.getElementById('form_sheld');
      if (formMarker?.parentNode && form) formMarker.parentNode.insertBefore(form, formMarker);
      formMarker?.remove();
      const sheld = doc.getElementById('sheld');
      if (sheldMarker?.parentNode && sheld) sheldMarker.parentNode.insertBefore(sheld, sheldMarker);
      sheldMarker?.remove();
    } catch (err) {
      warn?.(`[DungeonState] cabinet disengage: ${err}`);
    } finally {
      formMarker = null;
      sheldMarker = null;
      doc.body.classList.remove('ds-cabinet-on');
      engaged = false;
    }
  };

  const engage = (): boolean => {
    if (engaged) return true;
    // Fail-safe (§spec req 3): if ST's nodes moved in an update, refuse — plain chat wins.
    const sheld = doc.getElementById('sheld');
    const chatEl = doc.getElementById('chat');
    if (!sheld || !chatEl || !sheld.contains(chatEl)) {
      warn?.('[DungeonState] cabinet: expected ST nodes (#sheld > #chat) not found — staying in normal chat.');
      return false;
    }
    try {
      root!.innerHTML = renderCabinet(readDungeon(store, warn), view);
      const chatSlot = root!.querySelector('[data-cabinet-chat-slot]');
      const inputSlot = root!.querySelector('[data-cabinet-input-slot]');
      if (!chatSlot) throw new Error('shell rendered without a chat slot');

      sheldMarker = doc.createComment('ds-cabinet-home:sheld');
      sheld.parentNode!.insertBefore(sheldMarker, sheld);
      const form = doc.getElementById('form_sheld');
      if (form && inputSlot && sheld.contains(form)) {
        formMarker = doc.createComment('ds-cabinet-home:form');
        form.parentNode!.insertBefore(formMarker, form);
        inputSlot.appendChild(form); // native input → the full-width `>` row
      }
      chatSlot.appendChild(sheld); // ST keeps managing everything inside

      doc.body.classList.add('ds-cabinet-on');
      engaged = true;
      display?.setVisible(false); // mutual exclusion with the M8 panel
      fillSprites(root, pack);
      chatEl.scrollTop = chatEl.scrollHeight; // keep the log pinned to the latest turn
      return true;
    } catch (err) {
      warn?.(`[DungeonState] cabinet engage failed — restoring normal chat: ${err}`);
      disengage();
      return false;
    }
  };

  /** Reconcile desired ⨯ possible → actual. The resize listener, wish changes and toggle
   *  all land here. Below the breakpoint this mount stays out — with a shared wish, the
   *  mobile shell's reconciler (same wish, complementary band) mounts there instead. */
  const reconcile = (): void => {
    const want = w.get() && isWide();
    if (want && !engaged) {
      if (!engage()) w.set(false); // engage refused/failed: drop the wish so we don't retry-loop
    } else if (!want && engaged) {
      disengage();
    }
  };

  const toggle = (): void => {
    w.set(!w.get());
    if (!wish && w.get() && !isWide()) {
      // Legacy (private-wish) mode only: no mobile shell will pick this up below 1024.
      warn?.(`[DungeonState] cabinet is desktop-only (needs ≥${CABINET_BREAKPOINT}px) — will engage when wider.`);
    }
    reconcile();
  };
  w.onChange(() => reconcile()); // a toggle on the OTHER mount's controls reaches us here

  /** Per-turn/rewind refresh: swap ONLY the data panes' contents (chat + input rows hold
   *  ST's rehomed nodes and must never be re-rendered). renderCabinet stays the single
   *  source of truth: render a detached copy, transplant each pane's innards. */
  const refresh = (): void => {
    if (!engaged) return;
    try {
      const tpl = doc.createElement('template');
      tpl.innerHTML = renderCabinet(readDungeon(store, warn), view);
      for (const sel of ['.ds-cab-viewport', '.ds-cab-map', '.ds-cab-tabbed']) {
        const live = root!.querySelector(sel);
        const fresh = tpl.content.querySelector(sel);
        if (!live || !fresh) continue;
        if (sel === '.ds-cab-map') {
          // Keep the player's pan across turns (zoom already persists via view.mapZoom).
          const wrap = live.querySelector('.ds-cab-mapwrap');
          const [sl, st] = wrap ? [wrap.scrollLeft, wrap.scrollTop] : [0, 0];
          live.innerHTML = fresh.innerHTML;
          const newWrap = live.querySelector('.ds-cab-mapwrap');
          if (newWrap) {
            newWrap.scrollLeft = sl;
            newWrap.scrollTop = st;
          }
        } else {
          live.innerHTML = fresh.innerHTML;
        }
      }
      fillSprites(root, pack);
    } catch (err) {
      warn?.(`[DungeonState] cabinet refresh failed: ${err}`);
    }
  };

  // ---- control wiring (delegated on the persistent root, so it survives refreshes) ----
  root.addEventListener('click', ev => {
    const el = ev.target as HTMLElement;
    const tab = el.closest?.('.ds-cab-tab[data-cab-tab]') as HTMLElement | null;
    if (tab) {
      view.activeTab = (tab.getAttribute('data-cab-tab') as CabinetTabId) || 'character';
      root!.querySelectorAll('.ds-cab-tab[data-cab-tab],.ds-cab-tile').forEach(n => n.classList.remove('ds-active'));
      root!.querySelectorAll(`[data-cab-tab="${view.activeTab}"]`).forEach(n => n.classList.add('ds-active'));
      return;
    }
    const zoomBtn = el.closest?.('[data-map-zoom]') as HTMLElement | null;
    if (zoomBtn) {
      const mode = zoomBtn.getAttribute('data-map-zoom');
      const cur = view.mapZoom ?? 1;
      view.mapZoom =
        mode === 'fit'
          ? 1
          : Math.min(CAB_ZOOM_MAX, Math.max(1, mode === 'in' ? cur * CAB_ZOOM_STEP : cur / CAB_ZOOM_STEP));
      (root!.querySelector('.ds-cab-mapwrap') as HTMLElement | null)?.style.setProperty(
        '--ds-map-zoom',
        String(view.mapZoom),
      );
      return;
    }
    if (el.closest?.('[data-cabinet-exit]')) toggle();
  });
  root.addEventListener('change', ev => {
    const sel = (ev.target as HTMLElement).closest?.('[data-map-depth]') as HTMLSelectElement | null;
    if (!sel) return;
    view.mapDepth = Number(sel.value);
    refresh(); // the map SVG is depth-filtered at render time
  });

  win.addEventListener('resize', reconcile); // desktop-only: drop out below the breakpoint

  // ---- controls: platform button (TH: appended, so Display's survives) + /cabinet ----
  try {
    (buttons ?? tavernButtonHost(g, 'append'))?.register('Cabinet', toggle);
  } catch (err) {
    warn?.(`[DungeonState] could not register Cabinet button: ${err}`);
  }
  const ctx = g.SillyTavern?.getContext?.();
  if (ctx?.SlashCommandParser?.addCommandObject && ctx.SlashCommand?.fromProps) {
    ctx.SlashCommandParser.addCommandObject(
      ctx.SlashCommand.fromProps({
        name: 'cabinet',
        helpString: 'Toggle the full-screen Gold Box cabinet (desktop only; default off).',
        callback: () => {
          toggle();
          return '';
        },
      }),
    );
  }

  reconcile(); // sticky re-engage if the player left it on last session (and we're wide)
  return { refresh, toggle, isEngaged: () => engaged };
}
