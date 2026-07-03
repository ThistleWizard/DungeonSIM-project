# Live-test handover — §13 cartridge system v1 (branch `cartridges`)

**State of the branch:** system + content built test-first per `DungeonState-cartridges-spec.md`;
187 tests green, typecheck clean, `dist/dungeonstate.js` builds. Everything below is what still
needs a human in the running app before merge.

## Setup

1. `npm run build:script`, load `dist/dungeonstate.js` into Tavern Helper (per `LOADING.md`).
2. Re-import the regenerated `DungeonSIM-Phase2.json` (it changed: cartridge obedience line,
   caster spell seeding, region index).
3. Fresh chat.

## What to poke, in order

**1. Class cartridge activates at chargen (the injection switch).**
- Roll a MAGE. After chargen STEP 2 the seed block should include
  `_.insert('player.spells', {id:'light', name:'Light', ...})` (or whatever spells were picked).
- From the NEXT generation on, the injected prompt (check via ST's prompt-inspector / console)
  should show `[CLASS RULES — The Arcane Arts]` after the `[CURRENT STATE]` block, ending with
  `Spells known: Light (circle 1)…`.
- Control: roll a FIGHTER in another chat — no `[CLASS RULES]` section, injection identical to
  pre-cartridge behavior.

**2. The Light spell rides the light economy (the mechanical proof).**
- In a dark room, cast Light. Expect the model to emit
  `_.insert('inventory', {id:'conjured_light_1', name:'conjured light', fuel:20, lit:true, …})`.
- The `Light:` footer line should now read `conjured light (20)` and count DOWN each turn with
  no model bookkeeping; after ~20 turns it should vanish from inventory and the room goes dark.
- Recast → `conjured_light_2` (new id).

**3. Region cartridge loads on entry, retires on exit.**
- Descend to depth 3+ and steer toward the mines ("I follow the worked stone / search for the
  dwarven delvings" is a fair nudge for TEST purposes). The model should stamp new rooms with
  `region:'dwarven_mines'` in the room-add.
- While standing in a stamped room: `[REGION RULES — The Ironvein Delvings]` appears in the
  injection, ending with `Standing: deep_dwarves 0 (neutral), gravemaw_goblins 0 (neutral)`.
- Step back into an unstamped room: the section disappears (this is correct — unload-on-exit is
  the token win). Re-enter: it returns.

**4. Faction standing persists and clamps.**
- Do something a faction would care about (aid a dwarf patrol, trade honestly). Expect ONE
  `_.add('factions.deep_dwarves', 1);//reason` — not per-turn drift.
- The Standing line updates next turn (`+1 (tolerated)` at +1). State survives leaving/re-entering
  the region (factions are root-level, not room-level).
- If the model ever pushes past ±5, the applier clamps silently — standing can never exceed the
  scale.

**5. Rewind consistency (should be free, but confirm).**
- In a stamped mines room, swipe/regenerate a turn: the `[REGION RULES]` section and Standing
  line must match the rewound state (derived selection re-renders from the tree on every rewind
  path).
- Delete the AI turn that carried a `factions` add, re-run: standing must be back at its pre-turn
  value.

**6. Anti-railroading tone (§16 — judgment call, watch over several turns).**
- The mines: the model must NOT frame the dwarf/goblin conflict as a quest, must not nag the
  player toward siding, and must let the player walk through untouched. Patrols/skirmishes
  showing the war moving on its own = correct; "will you help the dwarves?" pressure = failure.
- The mage: no unprompted "you could cast a spell here" steering.

## Known seams / what a bug probably is

- **Cartridge text missing from injection** → check the injected prompt actually concatenates
  (store.renderInjection); confirm the runtime was rebuilt/reloaded.
- **Model ignores the rules while the section is present** → preset obedience line (TASK 2 /
  mutation_protocol preamble) may need strengthening — a preset tweak, not engine.
- **Model never stamps `region`** → the Room & Movement region-index patch is the teaching seam;
  consider echoing the stamp rule in the region cartridge harder. An unstamped interior room
  causes a one-turn rules dropout and nothing else (standing/spells/items all persist).
- **Standing drifts every turn** → tone problem in the region cartridge's STANDING paragraph
  (content edit in `src/library.ts`, no engine change).

## On pass

Merge checklist per the brief: CLAUDE.md status entry + Design §15 already updated on this
branch; mark live-verified in both, PR off `cartridges`, do not push to main directly.
