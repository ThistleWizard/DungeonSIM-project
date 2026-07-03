# DungeonState — Mobile shell: architecture spec

*The presentation-layer pivot. The owner plays on a phone, remote-accessing SillyTavern on a
laptop; the marquee UI (the M9 Cabinet) is desktop-only, so the interface doesn't run on the
device actually used. This spec inverts the default: **mobile-primary, desktop-as-enhancement,
one set of pure renderers behind an adaptive mount.** Mount strategy DECIDED (2026-07-03):
drawer/tab over ST's native chat.*

---

## 1. Principle & the decided fork

- **Mobile is the primary target.** Desktop (the Cabinet) becomes progressive enhancement, not
  the baseline. This is the inversion — everything visual has been desktop-first with mobile as a
  breakpoint fallback; flip it.
- **Mount strategy (DECIDED): drawer/tab over native chat.** Keep ST's native mobile chat as the
  base (it is a competent chat UI, and this is the lowest ST-internals coupling), and summon the
  game panels — Viewport / Map / Character / Inventory — as a tab bar + dismissable drawers layered
  on top. Rejected: reparenting `#sheld` into a phone Cabinet (inherits the Cabinet's fragility,
  fights the soft keyboard + safe-areas) and minimal command-only (no integrated UI on the device
  actually used).
- **THE PAYOFF IS VERIFICATION, NOT JUST UX.** When mobile is the target, the play environment IS
  the verification environment. The project's chronic bottleneck — unverified UI work piling up
  because it's built on desktop assumptions but only playable/testable on mobile — dissolves
  structurally. This is the main reason to do it, and to do it before more UI.

## 2. What already exists to build on (80% of it)

`src/display.ts` `bootstrapDisplay` already implements a container-responsive panel whose **narrow
mode is a drawer/tab layout**: single column + a tab bar (`ds-tabs`), tiles for
Map/Character/Inventory/Viewport (`renderDisplay` reusing the pure renderers), `isNarrow()` at
`innerWidth < 480`, tab-switch without a full re-render, a `DisplayHandle` (`setVisible`), default
OFF, sticky on desktop, "never auto-on on phones." It rides `onRefresh` so it's rewind-consistent.

**The pure renderers are device-agnostic and stay unchanged:** `renderMap`, `renderSheet`,
`renderInventory`, `renderViewport`, `renderDisplay`, `renderCabinet`. The pivot touches layout +
mount + styling, NOT the renderers. This is why it's a contained change, not a rewrite.

## 3. The one important change: dock → drawer (coexist, don't cover)

Today's narrow mode is a **fixed right-rail dock**; at `≤480px` it goes `width:100vw` and drops the
chat margin — i.e. it **covers** the chat. On mobile you want chat AND panels, summonable and
dismissable, never one obliterating the other. So the narrow mode evolves from *dock-that-covers*
into a *drawer-that-coexists*:

- **A persistent thin Viewport strip** at the top (the scene window / faced-mob sprite) — the one
  always-on piece of game state, small enough to leave the chat dominant.
- **Native ST chat** as the main scroll region, untouched.
- **The native input row**, untouched (no custom-input seam — same discipline the Cabinet settled).
- **A tab/drawer bar** (Map / Character / Inventory) that slides a **full-width overlay drawer** up
  over the chat on demand and dismisses back to chat. Not a permanent tile grid — a summoned panel.

## 4. Adaptive mount — reframe the Cabinet reconciler

There are now **two mounts sharing one renderer library**, selected by breakpoint:

- **≥1024px → the Cabinet** (tiled Gold Box shell) — a desktop luxury, unchanged.
- **<1024px → the mobile drawer shell** (this spec).

Today the Cabinet's resize reconciler simply **disengages** below 1024px, leaving nothing custom.
The fix: below the breakpoint it should **mount the mobile shell instead of dropping out**. Same
renderers, breakpoint-selected mount, one refresh bus (`onRefresh`). The Display panel, the Cabinet,
and the mobile shell should be reconciled into this single adaptive-mount model rather than three
overlapping toggles — decide during build whether the mobile shell subsumes the Display panel's
narrow mode outright (likely yes) or the two remain distinct toggles.

## 5. Readability & touch (the tracks desktop never needed)

- **Typography/scale track in `style.ts`.** The DOS pixel aesthetic (bitmap font, dense
  double-frames, SVG map) is charming at 27" and can be illegible at 6". Add a mobile scale track;
  where authenticity fights legibility on the phone, **legibility wins**. The pixel webfont stays a
  progressive enhancement over the monospace fallback.
- **Touch, not hover.** Tap targets ≥44px; no hover-only affordances; no right-click; drawers
  dismiss by tap-outside/swipe-down.
- **Viewport & safe-areas.** `viewport-fit=cover` + `env(safe-area-inset-*)` for the notch/home
  bar; the input row must sit above the soft keyboard, not under it.
- **Remote access is networking, not architecture.** Scripts run in the phone browser regardless of
  where ST is served; the only architectural fallout of "remote" is the touch/viewport items above
  plus tolerance for streaming latency. Access transport (Tailscale/LAN/tunnel) is out of scope.

## 6. Sequencing consequence

This lands **before chargen**. `DungeonState-chargen-spec.md` names "mobile-first, hard
requirement" — but that's hollow until the mobile shell it lives in exists. Revised content-phase
order: **class-cartridges merge → mobile shell → chargen (built natively mobile-first) → goals/
expansion content.** The Cabinet keeps its "done" status with a **desktop-only asterisk**.

## 7. Verification model (the reason this is worth it)

Every prior UI milestone was "live-verified in ST" on desktop. From here, the mobile shell is
live-verified **on the phone**, which is where play happens — so verification and play are the same
session. Ship a mobile poke-list handover (readability, drawer summon/dismiss, keyboard behavior,
per-turn refresh, rewind consistency, orientation change, breakpoint hand-off to/from the Cabinet).

## 8. Open questions (settle at build time)

1. Does the mobile shell **subsume** the Display panel's narrow mode, or coexist as a separate
   toggle? (Leaning: subsume — one mobile mount.)
2. Default ON or OFF on phones? Mobile-primary argues the Viewport strip + tab bar are on by
   default; weigh against the §14 default-OFF discipline and "plain chat always playable."
3. Drawer interaction model: bottom sheet vs full-screen overlay vs slide-in; swipe gestures.
4. Breakpoint value(s) and the desktop↔mobile hand-off (orientation changes, tablet middle-ground).
5. How the Viewport strip behaves in darkness / out of combat (empty, per the M8 rules).

## 9. Build/verify split & Fable-ability

Unlike the goals/expansion content tasks, **the mobile-shell BUILD cannot be run autonomously** —
it needs live mobile ST-DOM verification only the owner can do, so it's owner-and-assistant live
iteration, not a Fable run. But this **spec** (and any refinement of it) is pure design and
Fable-able: Fable can expand the layout/CSS/interaction design while the owner sleeps; the owner and
assistant then build and verify live on the phone. That keeps the Fable-burn goal and the
mobile-verification requirement from fighting each other.

## Definition of done (when built)

Adaptive mount (Cabinet ≥1024px / mobile drawer shell below) sharing one renderer library and one
refresh bus; the mobile shell coexists with native chat (Viewport strip + summonable drawers, chat
never covered); readability + touch + safe-area tracks in place; pure renderers unchanged; all tests
green + typecheck clean + `build:script` works; CLAUDE.md + `DungeonState-Design.md` updated; mobile
live-verify handover written and **verified on the phone**.
