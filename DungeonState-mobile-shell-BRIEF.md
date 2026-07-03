# DungeonState — Mobile shell: OPEN BRIEF (for Fable)

*A brief, not a spec. The ARCHITECTURE is already decided (see
`DungeonState-mobile-shell-spec.md`); your job is to flesh out the LAYOUT, CSS, and INTERACTION
design and build the layer that can be verified WITHOUT a phone — leaving only the live pass to
the owner. Deliver a design-detail doc first, then build test-first + mockup/spike-verified.*

---

## 1. The mission

The owner plays on a phone (remote-accessing SillyTavern on a laptop); every UI so far was built
and "live-verified" on DESKTOP, and the marquee shell (M9 Cabinet) is desktop-only. Build the
**mobile shell**: the primary game interface on a phone. The mount strategy is **DECIDED** —
**drawer/tab over ST's native chat**: keep ST's native mobile chat as the base, and layer the game
panels (Viewport / Map / Character / Inventory) as a tab bar + summonable, dismissable drawers on
top. Do NOT reparent `#sheld` (that's the Cabinet's desktop approach and its fragility).

Why it matters: making mobile primary makes the owner's play environment the *verification*
environment, which unclogs the project's chronic unverified-work backlog. Read
`DungeonState-mobile-shell-spec.md` in full — it is your fixed frame; this brief is the build order.

## 2. Codebase facts (you reuse ~80%; you do NOT rewrite renderers)

- **`src/display.ts` `bootstrapDisplay` already has a drawer-ish narrow mode.** Single column + a
  tab bar (`ds-tabs`), tiles for Map/Character/Inventory/Viewport built by the pure `renderDisplay`,
  `isNarrow()` at `innerWidth < 480`, tab-switch without a full re-render, a `DisplayHandle`
  (`setVisible`), default OFF, "never auto-on on phones," and it rides the runtime's `onRefresh` bus
  so it's rewind-consistent. This is your foundation — evolve it, don't start over.
- **The pure renderers are device-agnostic and STAY UNCHANGED:** `renderMap`, `renderSheet`,
  `renderInventory`, `renderViewport`, `renderDisplay`, `renderCabinet`. The pivot is layout + mount
  + styling only. If you find yourself editing a renderer's *content*, stop — that's out of scope.
- **`src/style.ts`** is the shared visual system: the Gold Box palette + `panel()` frame grammar +
  the pixel webfont (graceful monospace fallback). Readability work lives here as an ADDITIVE track.
- **The Cabinet's reconciler is the adaptive-mount seam.** `bootstrapCabinet` engages ≥1024px and
  its resize reconciler DISENGAGES below that, leaving nothing custom. The spec's §4 asks you to
  reframe this: below the breakpoint, mount the MOBILE shell instead of dropping out — two mounts,
  one renderer library, one `onRefresh` bus. Mutual-exclusion precedent already exists
  (`DisplayHandle.setVisible`, `appendInexistentScriptButtons` NOT `replaceScriptButtons`).
- **You can self-verify WITHOUT a phone — use the Cabinet's harness pattern.** `npm run build:mockup`
  → `dist/cabinet-mockup.html` (a fixture world driven through the REAL renderers) and
  `npm run build:spike` → `dist/cabinet-spike.html#off|on|cycle|broken` (a fake-ST DOM driving the
  REAL bootstrap, with console `[spike]` asserts) are how the Cabinet was proven headless before the
  owner's live pass. Build the analogous **mobile mockup + mobile spike** at a PHONE VIEWPORT, and
  headless-screenshot them (Chrome `--screenshot`, phone window size; note the file:// URL must use a
  literal SPACE, not `%20`). Those screenshots are the artifact the owner eyeballs.
- **ST seams (from the spec / Cabinet notes):** `#sheld` > `#chat` + `#form_sheld`; the native input
  is `#send_textarea` / `#send_but`. You are NOT reparenting these — the drawer layers OVER them —
  but you need their geometry to keep the input row above the soft keyboard and the drawer above the
  chat.

## 3. The design you flesh out — decide, and JUSTIFY in the design doc

Fixed by the spec (do not relitigate): drawer/tab over native chat; mobile-primary; reuse renderers;
dock→drawer *coexist* (never cover chat); adaptive mount reframing the reconciler; readability +
touch + safe-area tracks; this lands before chargen. **You design the rest:**

1. **The drawer interaction model.** Bottom sheet vs full-height overlay vs slide-in; how it's
   summoned (tab tap) and dismissed (tap-outside / swipe-down / a close affordance); whether one
   drawer at a time; the animation. Justify the choice for one-handed phone use.
2. **The persistent layout.** The spec calls for a thin always-on **Viewport strip** + native chat +
   native input + the tab/drawer bar. Lay it out concretely: heights, where the strip sits, how it
   yields when the drawer is open, behavior in darkness / out of combat (empty, per the M8 rules).
3. **Subsume or coexist.** Does the mobile shell absorb `bootstrapDisplay`'s narrow mode outright
   (likely — one mobile mount), or stay a separate toggle? Reconcile Display + Cabinet + mobile shell
   into ONE adaptive-mount model rather than three overlapping toggles. Justify.
4. **Default ON or OFF on phones.** Mobile-primary argues the strip + tab bar are on by default;
   weigh against §14's default-OFF discipline and "plain chat is always playable." Recommend one.
5. **The readability/typography track in `style.ts`.** A mobile scale: font sizes, frame density,
   map sizing, tap targets ≥44px. Where pixel-authenticity fights legibility on a 6" screen,
   **legibility wins** — say so in the CSS. The pixel webfont stays a progressive enhancement.
6. **Breakpoint(s) + hand-off.** The desktop↔mobile boundary value, orientation changes, the tablet
   middle-ground, and what happens live when the viewport crosses the breakpoint.
7. **Touch + viewport chrome.** `viewport-fit=cover` + `env(safe-area-inset-*)` for notch/home-bar;
   input-above-keyboard; no hover-only affordances; no right-click.

## 4. Non-negotiable rails

- **Renderers unchanged; additive everywhere.** No content renderer edits; `style.ts` gains a track,
  it doesn't lose one. No schema, applier, parser, or preset changes — this is presentation only.
- **Pure + guarded, test-first.** Any new pure layout/CSS-composition logic is unit-tested under
  Vitest; the mount glue is a guarded bootstrap in the `bootstrapDisplay`/`bootstrapCabinet` mold
  (fail-safe: missing `#sheld`/`#chat` ⇒ warn + refuse; errors ⇒ restore; never corrupt ST). Rides
  the `onRefresh` bus so it's rewind-consistent. All existing tests stay green; typecheck clean.
- **Self-verify headless; do NOT claim live-verified.** Build the mobile mockup + mobile spike
  harnesses and prove them headless (screenshots + `[spike]` console asserts, exactly as the Cabinet
  did). The owner does the real phone pass. Your handover says "spike/mockup-verified, awaiting phone
  live-verify" — never "live-verified."
- **Branch off `main`, ISOLATED, do NOT merge.** This is independent of the pending
  `class-cartridges` merge (no shared files), so it branches cleanly off main right now. Keep it its
  own branch for clean bug-attribution; the owner merges after the phone pass.
- **Mutual exclusion + defaults respected.** Use `appendInexistentScriptButtons` (not `replace`),
  `DisplayHandle.setVisible` for session-only exclusion, localStorage stickiness — the M8/M9
  conventions. Don't clobber the Display or Cabinet buttons.
- **Deliver the DESIGN DOC first** (extend/append `DungeonState-mobile-shell-spec.md` or a sibling
  `-design.md`): the §3 decisions answered with reasoning, an ASCII layout of the phone screen
  (portrait + drawer-open state), the CSS/interaction plan, and a test + harness plan. Commit it
  before the feature commit (`docs → feat`, the house order).
- **End with a mobile live-verify handover** (`HANDOVER-mobile-shell-livetest.md`): a phone poke-list
  — readability at arm's length, drawer summon/dismiss, keyboard-vs-input, per-turn refresh, rewind
  consistency, orientation change, breakpoint hand-off to/from the Cabinet at a laptop.

## 5. Definition of done

Design doc committed first (with ASCII phone mockups); the mobile shell built as a guarded mount that
coexists with native chat (Viewport strip + summonable drawers, chat never covered); the reconciler
reframed so <breakpoint mounts the mobile shell instead of disengaging; readability + touch +
safe-area tracks in `style.ts`; renderers untouched; mobile mockup + spike harnesses build and pass
headless with phone-viewport screenshots attached; all tests green + typecheck clean +
`build:script` works; CLAUDE.md + `DungeonState-Design.md` updated; handover written. **The owner
live-verifies on the phone before merge.**
