# Mobile shell — live-test handover (branch `mobile-shell`)

**Status: spike/mockup-verified HEADLESS — awaiting phone live-verify.** Nothing on this
branch has touched a real SillyTavern yet; this checklist is the phone pass, done in your
actual play environment (phone browser → remote ST on the laptop). Load `dist/dungeonstate.js`
rebuilt from THIS branch into Tavern Helper as usual (LOADING.md), `DungeonSIM-Phase2.json`
active.

What's already proven headless, so you don't have to: all 7 mobile spike scenarios pass
(default-off, in-flow mount with chat never covered, drawer open/close, exact DOM restore,
broken-ST refusal, out-of-band refusal, and the wide↔narrow Cabinet⇄mobile hand-off), the
M9 cabinet spike still passes 4/4 after the shared-wish refactor, 243 unit tests, and the
phone-viewport screenshots in `mobile-shell-shots/` (the look you should expect). What only
a phone can prove: the soft keyboard, real touch, real safe-areas, ST's real mobile layout,
and readability on actual glass.

## The pokes

1. **Toggle on.** On the phone, tap the new **Mobile** input-bar button (or `/mobile`).
   Expect: a thin Viewport strip appears ABOVE the chat (scene tint + caption; goblin sprite
   if something is faced), a MAP/CHAR/ITEMS tab bar appears ABOVE ST's input box, and the
   chat itself just gets a little shorter — nothing covers it, scroll position keeps working.
   If the Display panel was on, it hides itself.
2. **Readability at arm's length.** Open each drawer (tab tap). Sheet stats, inventory
   annotations, map room labels — all readable without pinching? The drawer text has a
   +2px legibility floor over the desktop sizes; note anything still squinty (tuning numbers
   live in `MOBILE_TRACK_CSS` / `MOBILE_STYLE`, one place).
3. **Drawer summon/dismiss, one-handed.** Tab tap opens; re-tap the SAME tab closes; the ✕
   closes; switching tabs swaps content without a flash. All reachable with a thumb?
4. **Keyboard vs input.** With the shell on (drawer closed AND drawer open): tap ST's input.
   The keyboard must not cover the input or the tab bar (they're in-flow in ST's own column,
   so they should ride ST's existing keyboard handling). Type a multiline draft — the drawer
   bottom should stay above the grown input (it re-measures on refresh/resize; if a very
   tall draft overlaps, note it).
5. **Full turn loop.** With the MAP drawer open, type a movement command and send. Expect:
   narration streams into the chat under the drawer (dismiss to read), and on turn end the
   strip caption, map, sheet and items all show post-turn state (same refresh bus as the M8
   panel). Then a combat turn: the strip should show the faced mob + HP with its sprite.
6. **Rewind consistency.** Swipe / delete a message with the shell on — strip + drawers must
   track exactly like the Display panel does (state comes from the same rewound tree).
7. **Darkness.** Let the torch die (or snuff it): strip goes void + "You stand in darkness.";
   map/sheet/items still open (they're knowledge, not sight — same as desktop).
8. **Orientation.** Rotate to landscape: shell stays (still <1024px), everything reflows,
   nothing clipped by the notch (safe-area gutters). Rotate back.
9. **Sticky + default-off.** Reload ST on the phone with the shell ON → re-engages. Toggle
   off, reload → stays off. Fresh browser → off (§14 default).
10. **The breakpoint hand-off (laptop).** On the desktop with the Cabinet ON, drag the window
    below 1024px: the Cabinet must restore ST AND the mobile shell must mount in its place
    (strip + tab bar). Widen again: shell out, Cabinet back. One wish drives both — `/mobile`
    and `/cabinet` now toggle the same thing; check toggling off from either side works.
    (Your old Cabinet sticky pref migrates to the new shared key on first run.)
11. **Fail-safe spot-check (optional, phone devtools or desktop narrow window):**
    `document.getElementById('sheld').id='x'`, `/mobile` → console warn, chat untouched;
    rename back.

## Known/expected

- ST's native input row keeps its stock look inside the shell (same deferral as the M9
  cabinet's input styling — polish after mechanics prove out).
- The strip out of combat shows the room name over the scene tint; the `[sprite]`
  placeholder text may peek on some heights — cosmetic, note it.
- Map drawer is fit-to-width, scroll to pan; no pinch zoom yet (deferred; the Cabinet's
  −/FIT/+ cluster can port if you want it).
- Swipe-down-to-dismiss is deliberately NOT in v1 (conflicts with scrolling drawer content);
  re-tap and ✕ are the dismissals. Tell me if a gesture feels missing in real use.
- Headless screenshots were taken at 482px width (headless Chrome's minimum window), so your
  phone will render slightly narrower than the shots — the layout is fluid.
- Bug attribution: this branch contains ONLY presentation + mount glue (mobile.ts, the
  cabinet's wish param, the style track, harnesses) on top of main — any state/engine
  weirdness is pre-existing, not this branch. It is independent of `class-cartridges`.

## If it breaks

`/mobile` toggles off (the wish is also droppable by reloading — default-off means a broken
engage can't recur without a toggle). Engage failures self-restore and refuse; worst case
reload ST. No engine, schema, applier, parser, or preset changes on this branch — the game
itself is never at risk.
