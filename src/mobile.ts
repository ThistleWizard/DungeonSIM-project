/**
 * mobile.ts — the MOBILE SHELL: drawer/tab over ST's native chat (the mobile-primary pivot;
 * design: DungeonState-mobile-shell-design.md, frame: DungeonState-mobile-shell-spec.md).
 * Same two-layer split as display.ts/cabinet.ts: a PURE `renderMobileShell` (unit-testable,
 * drives the mobile mockup) + a guarded `bootstrapMobile` (ST glue, spike-verified).
 *
 * The shape (portrait phone): a thin always-on VIEWPORT STRIP (72px — `renderViewport`
 * reshaped by scoped CSS, content untouched) over ST's native #chat, a 48px TAB BAR
 * (MAP / CHAR / ITEMS) directly above ST's native input, and a summonable DRAWER that
 * overlays ONLY the chat region — strip, tabs and input stay visible and USABLE while it's
 * open (type "go north" while looking at the map). Chat is never covered at rest.
 *
 * Mount strategy (spec-decided): NOT the Cabinet's reparenting. The strip and bar are OUR
 * OWN elements inserted IN-FLOW into #sheld's flex column (first child / before #form_sheld)
 * so they inherit ST's solved soft-keyboard behavior; ST's nodes are never moved, wrapped,
 * restyled or removed, and disengage just removes ours. The drawer is the only overlay
 * (absolute inside #sheld, spanning strip-bottom → bar-top via measured CSS offsets).
 *
 * Adaptive mount (the reconciler reframe): ONE shared `ShellWish` ('ds-shell-on', migrating
 * the legacy 'ds-cabinet-on') is width-banded across the two shells — Cabinet ≥1024px,
 * mobile shell <1024px. The bands are exclusive by construction, so crossing the breakpoint
 * with the shell on SWAPS mounts instead of dropping to plain chat, and the two mounts can
 * never fight. Default OFF (§14), sticky per browser.
 */
import { tavernButtonHost, type ButtonHost } from './buttons.js';
import { injectStyleOnce, renderViewport, type DisplayHandle } from './display.js';
import { renderMap } from './map.js';
import { renderInventory, renderSheet } from './sheet.js';
import { type Dungeon } from './schema.js';
import { readDungeon, type VariableStore } from './store.js';
import { PALETTE as C, esc, FONT_FAMILY, FONT_IMPORT_CSS, MOBILE_TRACK_CSS } from './style.js';
import { fillSprites } from './sprites.js';
import { DEFAULT_PACK, type SpritePack } from './pack.js';
import { CABINET_BREAKPOINT } from './cabinet.js';

// ---------------------------------------------------------------------------
// The shared shell wish — one sticky on/off intent, two width-banded mounts.
// ---------------------------------------------------------------------------

/** Minimal localStorage shape (injectable for tests / resilient to denial). */
export interface WishStorage {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
}

/** The one user intent "the shell is on", shared by the Cabinet and the mobile shell. */
export interface ShellWish {
  get: () => boolean;
  set: (v: boolean) => void;
  /** Both mounts' reconcilers subscribe here, so a toggle on EITHER control (Cabinet /
   *  Mobile button, /cabinet, /mobile) takes effect without waiting for a resize. */
  onChange: (fn: (v: boolean) => void) => void;
}

export const SHELL_WISH_KEY = 'ds-shell-on';
/** The M9 sticky key — read once as a fallback so an existing Cabinet pref carries over. */
const LEGACY_WISH_KEY = 'ds-cabinet-on';

/**
 * Build the shared wish over (possibly absent, possibly throwing) localStorage. State is
 * held in a closure and persisted best-effort, so a denied storage degrades to a
 * session-only wish instead of breaking the toggle. Default OFF (§14).
 */
export function createShellWish(ls: WishStorage | undefined | null): ShellWish {
  const read = (key: string): string | null => {
    try {
      return ls?.getItem(key) ?? null;
    } catch {
      return null;
    }
  };
  let cur = (read(SHELL_WISH_KEY) ?? read(LEGACY_WISH_KEY)) === '1';
  const listeners: Array<(v: boolean) => void> = [];
  return {
    get: () => cur,
    set: (v: boolean): void => {
      if (v === cur) return;
      cur = v;
      try {
        ls?.setItem(SHELL_WISH_KEY, v ? '1' : '0');
      } catch {
        /* session-only */
      }
      for (const fn of listeners) {
        try {
          fn(v);
        } catch {
          /* a broken listener must not break the wish */
        }
      }
    },
    onChange: fn => void listeners.push(fn),
  };
}

// ---------------------------------------------------------------------------
// Pure layer: renderMobileShell
// ---------------------------------------------------------------------------

const DRAWER_TABS = [
  { id: 'map', label: 'Map' },
  { id: 'character', label: 'Char' },
  { id: 'inventory', label: 'Items' },
] as const;
export type DrawerId = (typeof DRAWER_TABS)[number]['id'];

export interface MobileOptions {
  /** Which drawer is open; null/undefined = resting (chat dominant, drawer closed).
   *  VIEW state, owned by the render driver (bootstrap/mockup) — never dungeon state. */
  activeDrawer?: DrawerId | null;
}

/** Strip height (px) — the one always-on piece of game state; small enough that chat stays
 *  dominant. Shared with the drawer's fallback offset. */
const STRIP_H = 72;

/**
 * Scoped chrome for the shell. Lives inside the strip region (display.ts precedent: a
 * <style> shipped with the rendered HTML), so removing our nodes on disengage removes the
 * CSS too — nothing lingers in ST. The structural `>div` overrides reshape the reused
 * panel()/viewport markup (the exact Cabinet move) without touching any renderer.
 */
const MOBILE_STYLE =
  `<style>` +
  MOBILE_TRACK_CSS + // readability / touch / safe-area (style.ts, additive track)
  `.ds-mob{box-sizing:border-box;font-family:${FONT_FAMILY};color:${C.text}}` +
  `.ds-mob *{box-sizing:border-box}` +
  // ---- the viewport strip (in-flow, first child of #sheld) ----
  `.ds-mob-strip{flex:0 0 auto;height:${STRIP_H}px;background:${C.bg};overflow:hidden}` +
  `.ds-mob-strip>div{max-width:none!important;height:100%;width:100%}` +
  // Hide the reused panel's "— VIEWPORT —" title bar; zero its body padding: at 72px every
  // pixel is scene. (Structural selectors over panel(), the M9 pattern; renderer untouched.)
  `.ds-mob-strip>div>div:first-child{display:none}` +
  `.ds-mob-strip>div>div:last-child{padding:0!important}` +
  `.ds-mob-strip [data-viewport]{aspect-ratio:auto!important;height:100%;min-height:0}` +
  `.ds-mob-strip [data-sprite-slot] img{width:40px!important;height:40px!important}` +
  `.ds-mob-strip [style*="font-size:12px"]{font-size:13px!important}` + // caption legibility
  // ---- the tab bar (in-flow, directly above ST's native input) ----
  `.ds-mob-bar{flex:0 0 auto;display:flex;gap:6px;padding:6px;background:${C.bg};` +
  `border-top:1px solid ${C.frameDk}}` +
  `.ds-mob-tab{flex:1;background:${C.panel};color:${C.text};border:1px solid ${C.stroke};` +
  `border-radius:4px;font-family:${FONT_FAMILY};text-transform:uppercase;letter-spacing:1px}` +
  `.ds-mob-tab.ds-active{color:${C.amber};border-color:${C.amber};background:${C.frameDk}}` +
  // ---- the drawer (the ONLY overlay: covers the chat region on demand, never the strip/
  // bar/input; offsets measured by the driver into the CSS vars) ----
  `.ds-mob-drawer{position:absolute;left:0;right:0;z-index:2900;` +
  `top:var(--ds-mob-top,${STRIP_H}px);bottom:var(--ds-mob-bottom,110px);` +
  `display:flex;flex-direction:column;background:${C.bg};border-top:2px solid ${C.stroke};` +
  `box-shadow:0 -6px 14px rgba(0,0,0,.55);` +
  `visibility:hidden;opacity:0;transform:translateY(3%);` +
  `transition:opacity .18s ease-out,transform .18s ease-out,visibility .18s}` +
  `.ds-mob-drawer.ds-open{visibility:visible;opacity:1;transform:none}` +
  `@media (prefers-reduced-motion:reduce){.ds-mob-drawer{transition:none}}` +
  // Drawer header: recessed gold bar with the title + a 44px ✕ (explicit dismissal; the
  // active tab's re-tap also closes — no gesture dependence).
  `.ds-mob-head{flex:0 0 auto;display:flex;align-items:center;min-height:44px;` +
  `background:${C.frameDk};border-bottom:1px solid ${C.stroke};padding:0 4px 0 12px}` +
  `.ds-mob-title{flex:1;color:${C.amber};font-weight:bold;letter-spacing:2px;` +
  `text-transform:uppercase;font-size:14px}` +
  `.ds-mob-close{min-width:44px;background:${C.panel};color:${C.amber};` +
  `border:1px solid ${C.stroke};border-radius:4px;font-family:${FONT_FAMILY};font-size:16px}` +
  // Drawer tiles: all rendered, class-swap visible (M8/M9 pattern — tab switch ≠ re-render).
  `.ds-mob-tile{display:none;flex:1;min-height:0;overflow:auto;padding:8px;` +
  `flex-direction:column}` +
  `.ds-mob-tile.ds-active{display:flex}` +
  `.ds-mob-tile>div{max-width:none!important;width:100%}` +
  // Reused panels keep their own title bars hidden — the drawer header is the one title.
  `.ds-mob-tile>div>div:first-child{display:none}` +
  // The automap: release the SVG's desktop max-width cap; fit the drawer width, scroll long.
  `.ds-mob-tile svg{width:100%;max-width:none!important;height:auto}` +
  // LANDSCAPE on a short phone viewport: the fixed 72px strip + tab bar eat a third of the
  // height, squeezing chat (and the open drawer) to a couple of lines. Compress the chrome so
  // the text region breathes — strip halves, sprite shrinks to fit, bar/tile padding tightens.
  // 44px touch targets (button min-height) are untouched. Placed after the base rules so it
  // wins on source order; phone-only (tablets in landscape are taller than 450px). The drawer
  // top/bottom follow automatically — the driver re-measures the strip on the orientation
  // resize into --ds-mob-top. (Portrait and desktop are unaffected: additive, media-gated.)
  `@media (orientation:landscape) and (max-height:450px){` +
  `.ds-mob-strip{height:44px}` +
  `.ds-mob-strip [data-sprite-slot] img{width:32px!important;height:32px!important}` +
  `.ds-mob-bar{padding:3px 6px;gap:4px}` +
  `.ds-mob-tile{padding:6px}}` +
  `</style>`;

const TAB_LABEL: Record<DrawerId, string> = { map: 'Map', character: 'Character', inventory: 'Items' };

/**
 * Render the shell's three regions — strip, drawer, bar — as one HTML string. Pure +
 * deterministic. The bootstrap distributes the regions into ST's DOM (mockup: into a fake
 * column); refresh re-renders and transplants each region's innards.
 */
export function renderMobileShell(d: Dungeon, opts: MobileOptions = {}): string {
  const active = opts.activeDrawer ?? null;

  const strip =
    `<div data-mob-strip class="ds-mob ds-mob-strip">` +
    MOBILE_STYLE +
    renderViewport(d) + // content byte-identical to the M8 tile; CSS reshapes it
    `</div>`;

  const tiles: Record<DrawerId, string> = {
    map: renderMap(d.rooms, d.player.location, d.rooms?.[d.player.location]?.depth ?? d.meta.depth),
    character: renderSheet(d),
    inventory: renderInventory(d),
  };
  const drawer =
    `<div data-mob-drawer class="ds-mob ds-mob-drawer${active ? ' ds-open' : ''}">` +
    `<div class="ds-mob-head">` +
    `<span class="ds-mob-title" data-mob-title>${active ? esc(TAB_LABEL[active]) : ''}</span>` +
    `<button class="ds-mob-close" data-mob-close title="Close">&#10005;</button>` +
    `</div>` +
    DRAWER_TABS.map(
      t => `<div class="ds-mob-tile${t.id === active ? ' ds-active' : ''}" data-mob-tab="${t.id}">${tiles[t.id]}</div>`,
    ).join('') +
    `</div>`;

  const bar =
    `<div data-mob-bar class="ds-mob ds-mob-bar">` +
    DRAWER_TABS.map(
      t =>
        `<button class="ds-mob-tab${t.id === active ? ' ds-active' : ''}" data-mob-tab="${t.id}">${t.label}</button>`,
    ).join('') +
    `</div>`;

  return strip + drawer + bar;
}

// ---------- bootstrap (SillyTavern only): in-flow strip/bar + drawer overlay ----------

/** The mobile shell serves widths BELOW the Cabinet's boundary — one constant, imported not
 *  duplicated, so no width has two shells (or none) eligible. */
export const MOBILE_BREAKPOINT = CABINET_BREAKPOINT;

export interface MobileHandle {
  /** Re-render the shell regions from current state (runtime drives this via onRefresh). */
  refresh: () => void;
  /** The user-facing toggle ("Mobile" button and /mobile both call this) — flips the SHARED
   *  shell wish, so it is also "the Cabinet toggle" when the window is wide. */
  toggle: () => void;
  isEngaged: () => boolean;
}

/**
 * Mount the mobile shell (guarded, fail-safe), register the "Mobile" script button +
 * `/mobile`, and return a handle for runtime.ts. Returns undefined outside Tavern Helper so
 * importing this under Vitest is harmless. Fail-safes in the bootstrapCabinet mold:
 * missing/rearranged ST nodes ⇒ warn + refuse; engage errors ⇒ full restore (remove our
 * nodes, restore the viewport meta) — ST is never left dirty.
 */
export function bootstrapMobile(
  store: VariableStore,
  pack: SpritePack = DEFAULT_PACK,
  warn?: (m: string) => void,
  display?: DisplayHandle,
  wish?: ShellWish,
  buttons?: ButtonHost,
): MobileHandle | undefined {
  const g = globalThis as any;
  const win: Window | undefined = g.parent;
  const doc: Document | undefined = win?.document;
  if (!doc || !win) return undefined; // not inside Tavern Helper

  injectStyleOnce(doc, 'ds-font', FONT_IMPORT_CSS); // no-op if display/cabinet already loaded it

  const w = wish ?? createShellWish(g.localStorage);
  const view: MobileOptions = { activeDrawer: null };
  let engaged = false;
  let strip: HTMLElement | null = null;
  let drawer: HTMLElement | null = null;
  let bar: HTMLElement | null = null;
  let metaOriginal: string | null = null; // the viewport <meta> content before our tweak

  const isNarrow = (): boolean => (win.innerWidth ?? 0) < MOBILE_BREAKPOINT;

  /** Measure the drawer's span: strip bottom → bar top. Measured (not hardcoded) because
   *  ST's #form_sheld grows with a multiline draft. Re-run on open/refresh/resize. */
  const layoutDrawer = (): void => {
    try {
      const sheld = doc.getElementById('sheld');
      if (!sheld || !strip || !bar || !drawer) return;
      drawer.style.setProperty('--ds-mob-top', `${strip.offsetTop + strip.offsetHeight}px`);
      drawer.style.setProperty('--ds-mob-bottom', `${Math.max(0, sheld.clientHeight - bar.offsetTop)}px`);
    } catch {
      /* keep the CSS fallbacks */
    }
  };

  /** Open a drawer (or null to close): class swaps only, no re-render — scroll positions
   *  and the chat beneath are untouched. */
  const setDrawer = (id: DrawerId | null): void => {
    view.activeDrawer = id;
    if (!drawer || !bar) return;
    drawer.classList.toggle('ds-open', !!id);
    const title = drawer.querySelector('[data-mob-title]');
    if (title) title.textContent = id ? TAB_LABEL[id] : '';
    for (const el of [
      ...Array.from(bar.querySelectorAll('[data-mob-tab]')),
      ...Array.from(drawer.querySelectorAll('.ds-mob-tile')),
    ]) {
      el.classList.toggle('ds-active', el.getAttribute('data-mob-tab') === id);
    }
    if (id) layoutDrawer();
  };

  /** Append viewport-fit=cover to ST's viewport meta (needed for env(safe-area-inset-*) on
   *  notched phones); remember + restore on disengage. All env() uses carry 0px fallbacks,
   *  so a refusal here costs nothing. */
  const upgradeViewportMeta = (): void => {
    try {
      const meta = doc.querySelector('meta[name="viewport"]') as HTMLMetaElement | null;
      if (meta && meta.content && !meta.content.includes('viewport-fit')) {
        metaOriginal = meta.content;
        meta.content = `${meta.content},viewport-fit=cover`;
      }
    } catch {
      /* cosmetic only */
    }
  };
  const restoreViewportMeta = (): void => {
    try {
      const meta = doc.querySelector('meta[name="viewport"]') as HTMLMetaElement | null;
      if (meta && metaOriginal !== null) meta.content = metaOriginal;
    } catch {
      /* best effort */
    } finally {
      metaOriginal = null;
    }
  };

  const disengage = (): void => {
    try {
      strip?.remove();
      drawer?.remove();
      bar?.remove();
      restoreViewportMeta();
    } catch (err) {
      warn?.(`[DungeonState] mobile shell disengage: ${err}`);
    } finally {
      strip = drawer = bar = null;
      engaged = false;
    }
  };

  const engage = (): boolean => {
    if (engaged) return true;
    // Fail-safe: if ST's nodes moved in an update, refuse — plain chat wins.
    const sheld = doc.getElementById('sheld');
    const chatEl = doc.getElementById('chat');
    if (!sheld || !chatEl || !sheld.contains(chatEl)) {
      warn?.('[DungeonState] mobile shell: expected ST nodes (#sheld > #chat) not found — staying in normal chat.');
      return false;
    }
    try {
      const tpl = doc.createElement('template');
      tpl.innerHTML = renderMobileShell(readDungeon(store, warn), view);
      strip = tpl.content.querySelector('[data-mob-strip]');
      drawer = tpl.content.querySelector('[data-mob-drawer]');
      bar = tpl.content.querySelector('[data-mob-bar]');
      if (!strip || !drawer || !bar) throw new Error('shell rendered without its regions');

      // OUR nodes go in; ST's are never moved (the spec's non-reparenting rail). In-flow
      // strip + bar inherit ST's flex layout AND its solved soft-keyboard behavior.
      sheld.insertBefore(strip, sheld.firstChild);
      const form = doc.getElementById('form_sheld');
      if (form && form.parentNode === sheld) sheld.insertBefore(bar, form);
      else sheld.appendChild(bar); // degraded ST layout: bar still reachable at the bottom
      sheld.appendChild(drawer); // the overlay (absolute; #sheld is its containing block)

      // Wiring (fresh nodes each engage, so listeners never stack).
      bar.addEventListener('click', ev => {
        const t = (ev.target as HTMLElement).closest?.('[data-mob-tab]') as HTMLElement | null;
        if (!t) return;
        const id = t.getAttribute('data-mob-tab') as DrawerId;
        setDrawer(view.activeDrawer === id ? null : id); // re-tap the active tab = close
      });
      drawer.addEventListener('click', ev => {
        if ((ev.target as HTMLElement).closest?.('[data-mob-close]')) setDrawer(null);
      });

      upgradeViewportMeta();
      display?.setVisible(false); // session-only mutual exclusion with the M8 dock
      fillSprites(strip, pack);
      fillSprites(drawer, pack);
      layoutDrawer();
      engaged = true;
      return true;
    } catch (err) {
      warn?.(`[DungeonState] mobile shell engage failed — restoring normal chat: ${err}`);
      disengage();
      return false;
    }
  };

  /** Reconcile wish ⨯ width band → actual. Resize, wish changes and toggle all land here. */
  const reconcile = (): void => {
    const want = w.get() && isNarrow();
    if (want && !engaged) {
      if (!engage()) w.set(false); // engage refused/failed: drop the wish (no retry-loop)
    } else if (!want && engaged) {
      disengage();
    }
  };

  const toggle = (): void => {
    w.set(!w.get()); // onChange pokes every subscribed reconciler (this one + the Cabinet's)
    reconcile(); // and directly, in case we own a private wish
  };

  /** Per-turn/rewind refresh: re-render to a detached template and transplant each region's
   *  innards (every node in the shell is OURS — ST's stay where they are). View state
   *  (open drawer) is preserved because the fresh render uses the same `view`. */
  const refresh = (): void => {
    if (!engaged || !strip || !drawer || !bar) return;
    try {
      const tpl = doc.createElement('template');
      tpl.innerHTML = renderMobileShell(readDungeon(store, warn), view);
      for (const [live, sel] of [
        [strip, '[data-mob-strip]'],
        [drawer, '[data-mob-drawer]'],
        [bar, '[data-mob-bar]'],
      ] as const) {
        const fresh = tpl.content.querySelector(sel);
        if (fresh) live.innerHTML = fresh.innerHTML;
      }
      fillSprites(strip, pack);
      fillSprites(drawer, pack);
      layoutDrawer();
    } catch (err) {
      warn?.(`[DungeonState] mobile shell refresh failed: ${err}`);
    }
  };

  w.onChange(() => reconcile());
  win.addEventListener('resize', reconcile); // orientation changes fire this too

  // ---- controls: appended script button (Display's and Cabinet's survive) + /mobile ----
  try {
    (buttons ?? tavernButtonHost(g, 'append'))?.register('Mobile', toggle);
  } catch (err) {
    warn?.(`[DungeonState] could not register Mobile button: ${err}`);
  }
  const ctx = g.SillyTavern?.getContext?.();
  if (ctx?.SlashCommandParser?.addCommandObject && ctx.SlashCommand?.fromProps) {
    ctx.SlashCommandParser.addCommandObject(
      ctx.SlashCommand.fromProps({
        name: 'mobile',
        helpString: 'Toggle the mobile drawer shell (viewport strip + map/character/items drawers; <1024px).',
        callback: () => {
          toggle();
          return '';
        },
      }),
    );
  }

  reconcile(); // sticky re-engage if the shell was on last session (and we're narrow)
  return { refresh, toggle, isEngaged: () => engaged };
}
