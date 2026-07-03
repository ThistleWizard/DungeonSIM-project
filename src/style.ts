/**
 * style.ts — the shared Gold Box palette + tiny HTML helpers used by the player-facing
 * renderers (`sheet.ts`, `display.ts`, `footer` chrome). Keeping the palette and the card
 * wrapper in one place is what makes the four tiles read as a single display. The automap
 * (`map.ts`) renders SVG and keeps its own constants, but the hex values are kept in sync
 * with this palette so the panels match (see the MAP SYNC note at the bottom).
 *
 * The look: SSI Gold Box / Wizardry. Deep navy-black, parchment + gold, beveled double-line
 * frames with a recessed title bar. Pairs with a pixel webfont (see FONT note) for the full
 * DOS-CRPG feel. Swapping PALETTE reskins the whole UI; exports/signatures are stable so no
 * renderer needs to change.
 */

// ---------------------------------------------------------------------------
// PALETTE — 16-ish color SSI-flavored set. Swap these and the whole UI reskins.
// ---------------------------------------------------------------------------
export const PALETTE = {
  bg: '#15171c', // neutral dark charcoal — dungeon stone
  panel: '#1c1f26', // stone-gray panel fill
  stroke: '#c8a84a', // MAIN GOLD border
  text: '#d8c8a0', // parchment
  dim: '#7a6a4a', // faded parchment (secondary text)
  amber: '#f0d878', // bright gold (titles, highlights, lit things)
  hp: '#c43a3a', // blood red (HP, danger)
  accent: '#5a7ab8', // EGA blue (map edges, links)
  // extra tokens the Gold Box chrome uses (additive — old code ignores them):
  frameLt: '#8a7a3a', // gold bevel highlight (top/left)
  frameDk: '#3a3018', // gold bevel shadow (bottom/right) + title-bar fill
  stone: '#2a2a3a', // scene-window stone fill (viewport)
  green: '#5a9a4a', // EGA green (nature/goblin sprites placeholder)
} as const;

/** Escape text for safe interpolation into HTML/SVG. Coerces non-strings (undefined, an
 *  array, a number) to a string first, so malformed/partial state can never throw mid-render
 *  and kill a panel refresh — the applier tolerates bad data, the renderers must too. */
export function esc(s: unknown): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export interface PanelOptions {
  /** Cap the card width (px). `null` = no cap (fill the container/grid cell). Default 520. */
  maxWidth?: number | null;
  /** Stretch to fill the container height (for grid tiles). Default false. */
  fill?: boolean;
}

/**
 * A Gold Box card: beveled gold double-frame with a recessed title bar. Same signature as
 * before, so it's a drop-in for every caller.
 *
 * FONT: Silkscreen — the chosen Gold Box UI font. The display panel self-loads it from
 * Google Fonts (see FONT_IMPORT_CSS / bootstrapDisplay), so it applies even without any ST
 * Custom CSS. Falls back to monospace if the webfont can't load. (For an authentic VGA look
 * you can self-host "Px437 IBM VGA 8x16" and prepend it to this chain.)
 *
 * SINGLE quotes on the font name, never double: this string is interpolated into inline
 * `style="…"` attributes (panel frames), where a double quote TERMINATES the attribute and
 * silently strips every declaration after it (display:flex, overflow:hidden — the whole
 * frame). Caught by the M9 mockup; guarded by a cabinet test.
 */
export const FONT_FAMILY = `'Silkscreen', monospace`;
/**
 * Loads the theme webfonts (Silkscreen for the panel/chrome, VT323 for chat prose) into the
 * parent ST document — injected by bootstrapDisplay as the sole content of a dedicated <style>
 * element, which is the one place `@import` actually works in SillyTavern (it does NOT work in
 * the user's Custom CSS box — see the README). Loading both here means the Custom CSS theme
 * can just reference the fonts by name, no @import needed.
 */
export const FONT_IMPORT_CSS = `@import url('https://fonts.googleapis.com/css2?family=Silkscreen&family=VT323&display=swap');`;
const FONT = FONT_FAMILY;

export function panel(title: string, inner: string, opts: PanelOptions = {}): string {
  const maxWidth = opts.maxWidth === undefined ? 520 : opts.maxWidth;
  const maxWidthCss = maxWidth == null ? '' : `max-width:${maxWidth}px;`;
  const fillCss = opts.fill ? 'height:100%;' : '';
  // Outer: gold border + raised bevel (light top-left, dark bottom-right) via box-shadow insets.
  const frame =
    `font-family:${FONT};background:${PALETTE.panel};color:${PALETTE.text};` +
    `border:2px solid ${PALETTE.stroke};border-radius:2px;` +
    `box-shadow:inset 2px 2px 0 ${PALETTE.frameLt},inset -2px -2px 0 ${PALETTE.frameDk};` +
    `${maxWidthCss}width:100%;box-sizing:border-box;${fillCss}` +
    `display:flex;flex-direction:column;overflow:hidden`;
  // Title bar: recessed dark strip, centered bright-gold caps with the — TITLE — flourish.
  const titleBar =
    `background:${PALETTE.frameDk};color:${PALETTE.amber};` +
    `text-align:center;font-weight:bold;letter-spacing:1px;` +
    `padding:4px 8px;border-bottom:1px solid ${PALETTE.stroke};text-transform:uppercase`;
  const bodyPad = `padding:10px;flex:1;min-height:0;overflow:auto`;
  return (
    `<div style="${frame}">` +
    `<div style="${titleBar}">— ${esc(title)} —</div>` +
    `<div style="${bodyPad}">${inner}</div>` +
    `</div>`
  );
}

// ---------------------------------------------------------------------------
// MOBILE TRACK (additive — the mobile-shell readability/touch/safe-area rules).
// Injected ONLY by bootstrapMobile and scoped entirely under the shell's own
// `.ds-mob…` classes, so desktop chrome and ST itself are untouched. Kept here
// (not in mobile.ts) because it is the project's shared "what legible means on
// a phone" contract — the same reason the palette lives here.
// ---------------------------------------------------------------------------
export const MOBILE_TRACK_CSS =
  // Type basics for the shell chrome: no iOS auto-inflation, readable line length.
  `.ds-mob{-webkit-text-size-adjust:100%;-webkit-tap-highlight-color:transparent}` +
  // TOUCH: every interactive element is a >=44px target; manipulation kills the
  // 300ms double-tap-zoom delay. Tap, never hover — there is no hover on glass.
  `.ds-mob button{min-height:44px;touch-action:manipulation;cursor:pointer}` +
  `.ds-mob-tab{min-width:44px;font-size:14px}` +
  /* LEGIBILITY WINS: the Gold Box renderers carry inline 10–12px sizes that are
     right at 27" and illegible at 6". The renderers stay untouched (hard rail),
     so the floor is applied from OUTSIDE via attribute-substring overrides,
     scoped to the drawer. Where pixel-authenticity fights legibility on a
     phone, legibility wins — deliberately. */
  `.ds-mob-drawer [style*="font-size:10px"]{font-size:12px!important}` +
  `.ds-mob-drawer [style*="font-size:11px"]{font-size:13px!important}` +
  `.ds-mob-drawer [style*="font-size:12px"]{font-size:14px!important}` +
  `.ds-mob-drawer{line-height:1.35}` +
  // SAFE AREAS: notch/home-bar gutters (0px fallbacks — if viewport-fit=cover is
  // refused, env() reads 0 and nothing shifts). ST's own input handles the bottom
  // inset; the bar's is a fallback for layouts where it ends up bottommost.
  `.ds-mob-bar{padding-bottom:env(safe-area-inset-bottom,0px)}` +
  `.ds-mob-strip,.ds-mob-bar,.ds-mob-drawer{` +
  `padding-left:env(safe-area-inset-left,0px);padding-right:env(safe-area-inset-right,0px)}`;

/* ---------------------------------------------------------------------------
 * MAP SYNC: map.ts keeps its own SVG color constants. To match this palette,
 * set there: bg→#0a0a18, room stroke→#c8a84a (gold), current-room→#f0d878,
 * edges→#5a7ab8 (EGA blue), stub/dim→#7a6a4a, room fill→#141026 (panel indigo),
 * text→#d8c8a0 (parchment). Kept in sync as of the Gold Box restyle.
 * --------------------------------------------------------------------------- */
