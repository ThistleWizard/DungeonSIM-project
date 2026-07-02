# M9 Cabinet — live-test handover (branch `m9-cabinet`)

Load `dist/dungeonstate.js` (already rebuilt from this branch) into Tavern Helper as usual
(see LOADING.md), with `DungeonSIM-Phase2.json` active, **on desktop** (≥1024px window).
Everything below is already unit-tested + headless-spike-verified (`npm run build:spike` →
`dist/cabinet-spike.html#on|cycle|broken`); this checklist is the real-ST confirmation.

## The pokes

1. **Toggle on.** Click the new **Cabinet** input-bar button (or `/cabinet`). The full-screen
   shell should engage: viewport top-left, your REAL chat inside the Adventure frame, big map
   with depth dropdown + −/FIT/+ zoom top-right, Character/Items tabs below it, ST's own
   input box in the `>` row at the bottom. The Display panel (if it was on) hides itself.
2. **Full turn loop in-shell.** Type a command in the bottom row and hit Enter. Expect: ST
   sends normally → narration streams into the Adventure frame → mutations apply → footer
   embeds → viewport/map/sheet/items panes refresh to the post-turn state. Slash-command
   autocomplete should still pop in the input.
3. **Rewind consistency.** Swipe / edit / delete a message while the shell is on — the panes
   must track exactly as the M8 panel does (same refresh bus).
4. **Map controls.** Zoom in → pan by scrolling → next turn: pan/zoom survive the refresh.
   Descend a level (or use the fixture expectation): the depth dropdown lists both floors,
   "— you" marks yours, picking the old floor shows it.
5. **Toggle off.** EXIT button or `/cabinet`. ST must restore pixel-perfect (chat position,
   input position, no layout residue). Toggle back on — should re-engage cleanly.
6. **Sticky + default-off.** Reload ST with the cabinet ON → it should re-engage. Toggle off,
   reload → stays off. A fresh browser profile → off (the §14/§spec hard default).
7. **Breakpoint.** Shrink the window below 1024px → shell auto-disengages to plain chat;
   widen again → re-engages (if toggled on).
8. **Fail-safe spot-check (optional, console):** in devtools run
   `document.getElementById('sheld').id='x'`, `/cabinet` → console warn + normal chat stays;
   rename back.

## Known/expected

- The rehomed input row is functional but only lightly skinned (`margin:0;width:100%` + the
  fake input hidden). The full DOS-look styling of `#form_sheld`/`#send_textarea` is the
  polish pass AFTER the mechanics prove out — note what looks wrong, don't fix mid-test.
- Chat prose inherits the cabinet font stack inside the frame unless the ST theme overrides
  it. VT323 for `.mes` is Custom-CSS/polish territory.
- The Cabinet button appends after Display's (`appendInexistentScriptButtons`); if the
  button is missing, `/cabinet` still works — note it as a bug.
- Bug attribution: this branch contains ONLY cabinet/display-handle changes on top of main —
  any state/engine weirdness is pre-existing, not M9.

## If it breaks

`/cabinet` off (or the EXIT button) is always available; worst case reload ST — the shell is
default-off and cannot engage without the toggle. All state machinery is untouched by M9
(presentation + DOM glue only), so the game itself is never at risk.
