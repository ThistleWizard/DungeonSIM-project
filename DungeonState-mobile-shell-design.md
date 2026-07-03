# DungeonState — Mobile shell: DESIGN (layout, CSS, interaction)

*Companion to `DungeonState-mobile-shell-spec.md` (the fixed architecture frame) and
`DungeonState-mobile-shell-BRIEF.md` (the build order). The spec decided the WHAT — drawer/tab
over ST's native chat, mobile-primary, one renderer library behind an adaptive mount. This doc
decides the HOW: the §3 design questions answered with reasoning, the concrete phone layout,
the CSS/interaction plan, and the test + harness plan. Committed before any feature code
(house `docs → feat` order).*

Status target: **built test-first, mockup/spike-verified headless — awaiting the owner's phone
live-verify.** Never "live-verified" from this branch.

---

## 1. The §3 decisions, with reasoning

### 1.1 Drawer interaction model — bottom sheet rising from the tab bar

**Chosen: a full-width overlay drawer that rises from the tab bar and covers ONLY the chat
region — never the Viewport strip, never the tab bar, never the native input.** One drawer at
a time (the tabs are radio buttons). Summon: tap a tab. Dismiss: re-tap the active tab, or the
`✕` in the drawer header. Animation: `translateY(3%) + opacity` fade-in over 180ms ease-out,
disabled under `prefers-reduced-motion: reduce`.

Why this and not the alternatives:

- **Bottom-anchored beats slide-in-from-the-side** for one-handed portrait use: the summon
  affordance (the tab bar) lives in the thumb zone directly above the keyboard/input, and the
  drawer's dismiss affordances stay there too. A side drawer's close affordance ends up at the
  top corners — the dead zone for a thumb.
- **Covering only the chat region beats full-screen** because it keeps the native input usable
  *while the drawer is open*: you can stare at the map and type `go north` without a dismiss
  round-trip. That is the single best mobile interaction this layout buys, and full-screen
  overlays forfeit it.
- **Explicit dismissal (re-tap / ✕) beats gestures for v1.** "Tap outside" has no outside —
  the drawer occupies the whole chat region. Swipe-down-to-dismiss *conflicts with scrolling
  the drawer content* (the map pans, the sheet and inventory scroll); disambiguating
  drag-on-header from scroll-in-body is real work that can't be meaningfully verified headless.
  Deferred as a progressive enhancement after the phone pass proves the bones. This mirrors the
  Cabinet's discipline: mechanics first, polish after live confirmation.
- **One drawer at a time** because a 6" portrait screen has exactly one panel's worth of space,
  and because it makes drawer state a single nullable value (`activeDrawer: 'map' | 'character'
  | 'inventory' | null`) — the same trivially-testable view-state shape as M8's `activeTab` and
  M9's `CabinetOptions`. View state, never dungeon state: rewind untouched.

### 1.2 The persistent (resting) layout

Portrait phone, drawers closed — **chat is dominant; our chrome is one thin strip + one thin
bar:**

```
┌────────────────────────────────────┐
│  ST top bar (untouched)            │  ST chrome
╞════════════════════════════════════╡ ← #sheld begins (ST's flex column)
│ ┌────────────────────────────────┐ │
│ │ VIEWPORT STRIP · 72px      ▟█▙ │ │  ours, IN-FLOW (first child of #sheld)
│ │▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁│ │  scene tint + 44px sprite + caption
│ │ Goblin Skirmisher — HP 5/8     │ │  (renderViewport, CSS-reshaped)
│ └────────────────────────────────┘ │
│                                    │
│  ST native #chat  (flex:1)         │  narration scrolls here
│  > meet it — mace to the ribs      │  NEVER covered at rest
│  The mace comes around flat and    │
│  hard and the skirmisher folds …   │
│                                    │
│ ┌──────────┬──────────┬──────────┐ │
│ │   MAP    │   CHAR   │  ITEMS   │ │  tab bar · 48px, ours, IN-FLOW
│ └──────────┴──────────┴──────────┘ │  (inserted before #form_sheld)
│ ┌────────────────────────────────┐ │
│ │ ST native input (#form_sheld)  │ │  untouched — ST owns keyboard,
│ └────────────────────────────────┘ │  send path, autocomplete
╘════════════════════════════════════╛ ← env(safe-area-inset-bottom)
```

Drawer open (MAP tab):

```
┌────────────────────────────────────┐
│  ST top bar (untouched)            │
╞════════════════════════════════════╡
│ ┌────────────────────────────────┐ │
│ │ VIEWPORT STRIP (stays put)     │ │  the always-on HUD — combat state
│ └────────────────────────────────┘ │  visible even while map-gazing
│ ┏━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━┓ │
│ ┃ — MAP —                    [✕] ┃ │  drawer header · 44px
│ ┃ ┌────────────────────────────┐ ┃ │
│ ┃ │      automap SVG           │ ┃ │  ABSOLUTE overlay over the chat
│ ┃ │   ┌──┐   ┌──┐              │ ┃ │  region only; #chat's DOM + scroll
│ ┃ │   │R2│───│R4│ @YOU         │ ┃ │  position untouched underneath
│ ┃ │   └──┘   └┬─┘              │ ┃ │
│ ┃ │          ┌┴─┐ ?            │ ┃ │  (fit-width; long content scrolls)
│ ┃ │          │R3│              │ ┃ │
│ ┃ │          └──┘              │ ┃ │
│ ┃ └────────────────────────────┘ ┃ │
│ ┗━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━┛ │
│ ┌──────────┬──────────┬──────────┐ │
│ │ ▐ MAP ▌  │   CHAR   │  ITEMS   │ │  active tab lit; RE-TAP CLOSES
│ └──────────┴──────────┴──────────┘ │
│ ┌────────────────────────────────┐ │
│ │ ST native input — STILL USABLE │ │  type "go north" with the map open
│ └────────────────────────────────┘ │
╘════════════════════════════════════╛
```

Concrete numbers (all in the mobile track, tunable at the live pass):

| Piece            | Size                               | Notes |
|------------------|------------------------------------|-------|
| Viewport strip   | 72px fixed height                  | scene tint + 44px sprite + caption bar |
| Tab bar          | 48px (buttons ≥44px tap target)    | 3 tabs: MAP / CHAR / ITEMS |
| Drawer header    | 44px (title + ✕, both tappable)    | ✕ is a 44×44 target |
| Drawer body      | fills chat region, `overflow:auto` | map fit-width; sheet/items scroll |
| Native input     | ST's own, unmeasured               | we never size or move it |

- **How the strip yields when the drawer opens: it doesn't.** It is the one always-on piece of
  game state (the spec's words) — mid-combat you can open Items to check for a potion and still
  see the faced mob's HP. 72px is cheap; the drawer takes the chat region instead.
- **Darkness / out of combat:** the strip reuses `renderViewport`, so the M8 rules come free —
  darkness ⇒ black void + "You stand in darkness." (empty sprite slot); no mob faced ⇒ room
  name caption, `[sprite]` placeholder suppressed at strip size; combat ⇒ faced mob + HP +
  locked sprite.
- **How the strip reuses the viewport without touching the renderer:** the exact Cabinet
  precedent (`.ds-cab-pane [data-viewport]{aspect-ratio:auto!important;…}`). The strip's scoped
  CSS uncaps the panel width, hides the `— VIEWPORT —` title bar (structural selector on
  `panel()`'s title div), zeroes the body padding, releases the 4:3 aspect, and resizes the
  sprite `<img>` to 44px. `renderViewport`'s content — captions, darkness rule, sprite slot,
  `data-viewport` hook — is byte-identical.

### 1.3 Subsume or coexist — ONE adaptive shell, width-banded; Display stays a desktop dock

**Chosen: the mobile shell subsumes the Display panel's narrow mode as THE mobile mount, and
the Cabinet + mobile shell become one logical "shell" with a single sticky wish, selected by
width band.**

- **One shared wish, two mounts.** A new `ShellWish` (a ~20-line observable over localStorage
  key `ds-shell-on`, first read migrates from the legacy `ds-cabinet-on`) is created in
  runtime's bootstrap and handed to BOTH `bootstrapCabinet` and `bootstrapMobile`. Each mount
  reconciles `want = wish && inMyBand`: the Cabinet's band is `≥1024px` (unchanged), the mobile
  shell's is `<1024px`. The bands are exclusive **by construction**, so mutual exclusion between
  the two shells needs no cross-calls — and the brief's reconciler reframe falls out for free:
  crossing below the breakpoint with the shell on, the Cabinet's reconciler disengages exactly
  as today, and the mobile shell's reconciler (same resize event, same wish) engages. Nothing
  disappears; the shell *changes form*. Toggling either button (or `/cabinet`, `/mobile`) flips
  the one wish; the wish's `onChange` pokes both reconcilers so a toggle takes effect without
  waiting for a resize.
- **Back-compat: `bootstrapCabinet`'s wish parameter is optional.** When absent (the existing
  spike harness, any direct caller) it builds a private wish over its own legacy key and behaves
  byte-for-byte as the live-verified M9 code. The cabinet edit is a handful of lines
  (`desiredOn` reads/writes go through the wish; subscribe → reconcile), not a rework — the M9
  engage/disengage/refresh machinery is untouched.
- **Why subsume Display's narrow mode rather than evolve it in place:** `bootstrapDisplay` is a
  live-verified desktop right-rail dock whose narrow fallback covers the chat — the exact
  behavior the spec deprecates. Editing its mount semantics risks the desktop feature to fix the
  mobile one. Instead the mobile shell is a NEW guarded mount (`src/mobile.ts`, same two-layer
  split), and Display keeps its "never auto-on on phones" guard — its narrow mode becomes moot,
  not broken. The mobile shell calls `display.setVisible(false)` on engage (the session-only
  M8/M9 convention) so a desktop-sticky Display can never fight the shell in the 480–1024 band.
  Net: **three toggles become two** (shell + desktop dock), and the shell is one wish.

### 1.4 Default ON or OFF on phones — OFF, sticky after first enable

**Recommendation: default OFF.** Mobile-primary is about where verification happens, not about
forcing chrome on. The §14 discipline ("plain chat is always playable", default OFF) has earned
its keep three times — and it matters MOST on the owner's primary play device: if the shell
misbehaves on the phone, the phone is where a broken default hurts most and where devtools are
least available. The cost of OFF is one tap on the **Mobile** script button (or `/mobile`),
once — the wish is sticky per browser, and the phone browser's localStorage is its own (remote
access means the laptop's stickiness never bleeds into the phone anyway). Fail-safe posture and
mobile-primacy are not in tension: the shell earns default-ON *after* it survives the phone
pass, as a one-line flip if the owner wants it.

### 1.5 The readability/typography track in `style.ts` — additive `MOBILE_TRACK_CSS`

One new exported CSS string (style.ts GAINS a track, loses nothing), scoped entirely under the
shell's own classes (`.ds-mob…`), injected only by `bootstrapMobile`:

- **Tap targets:** every interactive element in the shell (`.ds-mob-tab`, drawer ✕) gets
  `min-height:44px` (and ≥44px effective width); tab text 14px.
- **Legibility floor for reused renderers** — the one place pixel-authenticity loses, and the
  CSS says so in a comment: the Gold Box renderers carry inline `font-size:10/11/12px`, dense
  and correct at 27", illegible at 6". The renderers stay untouched, so the floor is applied
  from OUTSIDE via attribute-substring overrides scoped to the drawer:
  `.ds-mob-drawer [style*="font-size:10px"]{font-size:12px!important}` (and 11→13, 12→14).
  Brittle-looking but deliberate: it is additive, self-contained, renderer-blind, and dies
  gracefully (worst case: original small text). **Where authenticity fights legibility on a 6"
  screen, legibility wins.**
- **Type basics:** `-webkit-text-size-adjust:100%`, `line-height:1.35+` in the drawer,
  `touch-action:manipulation` on the tabs (kills the 300ms double-tap-zoom delay), no hover-only
  styling anywhere (active-state classes only), `-webkit-tap-highlight-color` tamed.
- **Safe areas:** the tab bar carries `padding-bottom:env(safe-area-inset-bottom,0px)` ONLY
  when it is the bottommost element (it isn't — ST's input is below it, and ST handles its own
  inset; the fallback-0 keeps us correct if ST's layout changes); the drawer and strip take
  `env(safe-area-inset-left/right,0px)` gutters for notched landscape.
- The pixel webfont (Silkscreen) stays the progressive enhancement it already is; the track
  never blocks on it.

### 1.6 Breakpoint(s) + hand-off — one boundary, 1024, shared with the Cabinet

- **One breakpoint: `CABINET_BREAKPOINT` (1024px), imported — not duplicated — by the mobile
  shell.** Two mounts sharing one constant means there is NO width at which both engage and NO
  width at which neither is eligible: `<1024` mobile, `≥1024` Cabinet.
- **Tablet middle-ground (768–1023) gets the mobile shell.** A 10" tablet in portrait is a big
  phone, not a small desktop: touch-first, no hover, soft keyboard. The drawer layout wastes
  nothing at that size (the drawer just gets roomier). A dedicated tablet layout is a
  possible later track, not v1.
- **Orientation change / live resize:** both reconcilers listen to `resize` (orientation
  changes fire it) and re-evaluate `wish && band`. Phone rotates to landscape (~915px wide):
  still `<1024` → shell stays, layout reflows (the strip and bar are in-flow, so this is free).
  A laptop window dragged across 1024 with the shell on: Cabinet disengages (its live-verified
  restore) and the mobile shell engages in the same resize storm, or vice versa — the
  "instead of disengaging" hand-off the brief asks for. Order between the two listeners doesn't
  matter because the bands are exclusive and each mount only touches its own nodes.

### 1.7 Touch + viewport chrome

- **The keyboard problem is solved by NOT fighting it: the strip and tab bar are in-flow
  children of `#sheld`** (ST's own flex column), not fixed overlays. ST already keeps
  `#form_sheld` above the soft keyboard on mobile; anything that is a flex sibling of `#chat`
  rides that solved behavior for free. Fixed-position bottom bars are exactly the thing iOS
  visualViewport makes miserable — we don't build one. (This is the same lesson as the
  Cabinet's "no custom-input seam": reuse ST's solved problem.) To be precise about the
  boundary: we **add our own elements** into `#sheld` and remove them on disengage; we never
  move, wrap, restyle, or remove ST's nodes — the spec's "don't reparent `#sheld`" rail is
  about ST's nodes, and it holds.
- **The drawer is the only overlay:** absolutely positioned inside `#sheld` (which is
  `position:absolute` in stock ST — a containing block), spanning from the strip's bottom edge
  to the tab bar's top edge via two CSS vars (`--ds-mob-top` / `--ds-mob-bottom`) measured on
  open/refresh/resize. Measured (not hardcoded) because `#form_sheld` grows with a multiline
  draft.
- **`viewport-fit=cover`:** on engage, appended to ST's existing `<meta name="viewport">` if
  absent (original content remembered; restored on disengage; whole thing try/caught). All
  `env()` uses carry `,0px` fallbacks, so if the meta tweak is refused nothing breaks — the
  inset just reads 0.
- **No hover, no right-click:** every affordance is a plain tap on a ≥44px button. The map pans
  by native scroll; pinch-zoom on the map is deferred (the Cabinet's −/FIT/+ cluster could port
  later; v1 renders the map fit-to-width, which the M6 SVG already does gracefully).

## 2. Module & mount plan (the code shape)

**`src/mobile.ts`** — the same two-layer split as display.ts/cabinet.ts:

- **`renderMobileShell(d, opts)` (PURE, unit-tested).** Returns one HTML string:
  `MOBILE_STYLE + <div data-mob-strip> + <div data-mob-drawer> + <div data-mob-bar>`. The
  bootstrap renders it into a `<template>` and places the three regions; tests assert the
  string. Strip = `renderViewport(d)` (CSS-reshaped). Drawer = header (+✕) over three tiles —
  `renderMap` / `renderSheet` / `renderInventory` — all rendered, class-swap visible (the
  M8/M9 pattern; tab switch never re-renders). Bar = three ≥44px tabs. `MobileOptions =
  { activeDrawer?: DrawerId | null }` — view state, driver-owned, `null` (resting) default.
- **`createShellWish(g, key, legacyKey)` (pure-ish, unit-tested with a fake localStorage):**
  `{ get, set, onChange }`.
- **`bootstrapMobile(store, pack, warn, display, wish?)` (guarded ST glue).** Fail-safes in the
  bootstrapCabinet mold: no TH globals ⇒ `undefined` (Vitest-safe); missing `#sheld`/`#chat`
  or `#sheld` not containing `#chat` ⇒ warn + refuse; engage errors ⇒ `disengage()` (remove our
  three nodes, drop the body class, restore the viewport meta) — ST is never left dirty.
  Registers the **"Mobile"** input-bar button via `appendInexistentScriptButtons` (Display's
  and Cabinet's buttons survive) + `/mobile`. Engage: insert strip as `#sheld`'s first child,
  bar before `#form_sheld` (fallback: append), drawer appended (absolute); wire delegated
  clicks; `display?.setVisible(false)`; `fillSprites`. `refresh()` (on the runtime's onRefresh
  bus, like every other surface): re-render to a template, transplant strip innards + each
  drawer tile + bar (active states preserved from view state), `fillSprites`, re-measure the
  drawer span. Returns `MobileHandle { refresh, toggle, isEngaged }`.

**`src/cabinet.ts`** — surgical edit only: optional trailing `wish?: ShellWish` param;
`desiredOn` becomes reads/writes through the wish (private legacy-key wish when the param is
absent — existing callers and the M9 spike behave identically); `wish.onChange(reconcile)`.
Engage/disengage/refresh untouched.

**`src/style.ts`** — gains `MOBILE_TRACK_CSS` (§1.5). Nothing else changes.

**`src/runtime.ts`** — bootstrap builds one `ShellWish`, passes it to both shells, registers
`mobile.refresh` on the same onRefresh bus. Order: display → cabinet → mobile.

Renderers untouched: `renderMap`, `renderSheet`, `renderInventory`, `renderViewport`,
`renderDisplay`, `renderCabinet`. No schema/applier/parser/preset changes.

## 3. Test plan

**`tests/mobile.test.ts`** (pure layer, Vitest):
- all three drawer panes render from state (map `<svg>`, sheet name/HP, inventory item);
- structure: strip/drawer/bar regions present; strip carries `data-viewport` +
  `data-sprite-slot` (the M7 hook survives the reshape); drawer has a ✕ (`data-mob-close`);
  three `data-mob-tab` buttons;
- resting default: no drawer open (`activeDrawer` absent ⇒ no `ds-open`); `activeDrawer:'map'`
  marks tab + tile active; all tiles always rendered (class-swap contract);
- combat vs room caption in the strip; darkness ⇒ "You stand in darkness.";
- deterministic; no-throw on `DungeonSchema.parse({})` AND on the malformed-mob fixture (the
  live-M8 crash shape);
- the single-quoted-font regression guard (inline style survives through `overflow:hidden`);
- `createShellWish`: get/set/persistence via fake storage, legacy-key migration, onChange fires.

**`tests/style.test.ts`** additions: `MOBILE_TRACK_CSS` exported; contains `min-height:44px`,
`env(safe-area-inset`, the legibility-floor overrides, `touch-action:manipulation`; no
double-quoted font name.

Bootstrap glue is covered by the spike (project precedent: bootstraps are spike-verified, not
unit-tested).

## 4. Harness plan (headless self-verification — the Cabinet pattern at a phone viewport)

- **`npm run build:mobile-mockup`** → `dist/mobile-mockup.html` (`tools/mobile-mockup-entry.ts`
  + `tools/build-mobile-mockup.mjs`): fixture world + canned narration through the REAL
  `renderMobileShell`, a stand-in chat column + fake input row sized like ST's. URL hash picks
  the state for screenshots: `#rest`, `#map`, `#character`, `#inventory`, `#dark`.
- **`npm run build:mobile-spike`** → `dist/mobile-spike.html#…` (`tools/mobile-spike-entry.ts`
  + `tools/build-mobile-spike.mjs`): the same fake-ST DOM as the M9 spike (`#sheld` > `#chat` +
  `#form_sheld`, absolute positioning habits) driving the REAL `bootstrapMobile`. Console
  `[spike]` asserts; FAIL flips `document.title`. Scenarios:
  - `#off` — bootstrap only: default OFF, fake ST untouched;
  - `#on` — toggle: strip + bar land in-flow inside `#sheld`, chat messages intact, chat region
    still laid out (nonzero height, drawer hidden) — *chat never covered at rest*;
  - `#drawer` — tab tap opens (overlay visible, chat DOM + scroll untouched beneath, input row
    still present); re-tap closes;
  - `#cycle` — toggle on→off: DOM restored exactly (snapshot compare), no residue;
  - `#broken` — `#sheld` renamed: refuse, chat usable;
  - `#wide` — `innerWidth` forced ≥1024 (Object.defineProperty): mobile refuses its band;
  - `#handoff` — BOTH shells bootstrapped on one shared wish; wide ⇒ cabinet engaged / mobile
    not; force narrow + dispatch `resize` ⇒ cabinet disengaged AND mobile engaged (the
    reconciler-reframe money assert); widen back ⇒ swap reverses.
- **Headless verification:** Chrome `--headless --screenshot --window-size=412,915` over the
  mockup hashes (phone portrait; the file:// URL uses a literal space) + `--window-size=412,915`
  and `--window-size=1400,900` runs of the spike with console captured
  (`--enable-logging=stderr`); the EXISTING cabinet spike is re-run to prove the wish refactor
  changed nothing. Screenshots saved under `mobile-shell-shots/` (committed — `dist/` is
  gitignored) and referenced from the handover.

## 5. Deferred (explicitly out of v1)

Swipe-down dismissal + drag handle; pinch/button map zoom in the drawer; a Spells tab (waits
for `class-cartridges` to merge — this branch must not touch it); default-ON on phones (flip
after the phone pass earns it); a dedicated tablet layout; DOS-look skinning of ST's native
input (same deferral as M9); retiring `bootstrapDisplay`'s narrow mode outright (moot, not
removed — no reason to touch a live-verified module's internals from this branch).
