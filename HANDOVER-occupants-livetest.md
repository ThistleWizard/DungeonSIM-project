# Occupants — live-test handover (branch `occupants`)

**Status: BUILT test-first, full suite green (284 tests) + typecheck clean + `build:script` OK —
awaiting live-verify in SillyTavern.** The persistent-agents layer: rooms gain `occupants[]` —
NPCs, merchants, and latent/fled monsters that outlive the encounter and the visit. Pure engine +
renderer + preset work; parser/store/runtime/rewind untouched. Load `dist/dungeonstate.js` rebuilt
from THIS branch (`occupants@…`) into Tavern Helper (LOADING.md), with the paired
`DungeonSIM-Phase2.json` (**BUILD: occupants**) active.

What's proven headless, so you don't have to: schema defaults (old saves read `occupants:[]`),
the whole applier lifecycle (promote/demote/flee/death + the four guards), the two presence
renderers, the inject/footer/map wiring, occupant sprite locking, and shop conservation — all
unit-tested (`tests/applier.test.ts`, `tests/occupants.test.ts`, + schema/inject/footer/map/
sprites cases). What only live play proves: that the model actually USES the new grammar naturally
(authors figures sparingly, reuses ids in combat, marks flight, trades via `_.move`) and that the
§16 tone holds (people are in the world, not quest kiosks).

## The pokes

1. **A figure appears + persists.** Play until an NPC/creature is present (or steer: "a dwarf
   smith is working a forge here"). Expect the model to `_.insert` a `rooms.<id>.occupants` entry.
   Confirm: the footer shows a **`Figures:`** line (e.g. `Figures: Korag (trades)`); leave the room
   and come back — the figure is **still there** (persisted, not re-improvised). Check `/map` hover
   over the room: it names the figure.
2. **Darkness conceals figures.** Let your light die in a room with a figure: the `Figures:` line
   **vanishes** (concealed like contents), but the model still knows they're there (it reads the
   un-gated `Present:` line). Relight → the line returns.
3. **Combat with a listed figure (promotion + wound persistence).** Provoke a listed monster
   figure. Expect the model to start combat reusing the **same id**. Wound it, then break off
   (flee or talk it down) so it leaves combat **alive**. Confirm the figure is back in the room
   **carrying the wounds it took** (its `Present:` hp reflects the fight, not a reset). Re-engage →
   it starts at those same wounds, not full.
4. **Flight leaves a lurker.** In a fresh fight, drive a NEW creature to run (don't kill it).
   Expect it to become a hostile figure in the room ("fled here") that you can re-encounter — as
   opposed to a mob you simply kill (corpse) or one that's banished for good (gone).
5. **Death drops body + spills tracked goods.** Kill a merchant (or any figure carrying tracked
   `inventory`). Confirm: a **corpse** in `Here:`, the figure **gone** from `Figures:`, and the
   merchant's **stock now on the floor** (takeable). Kill a plain monster figure → corpse is
   **empty** until searched (lazy-reveal loot unchanged).
6. **Shopping.** Trade with a merchant: "buy the iron lantern." Expect two `_.move`s (goods one
   way, gold the other) with a model-set price. Confirm the lantern is in your pack, your gold
   dropped by the price, the merchant's gold rose, and its stock lost the lantern. Try to buy
   something you can't afford → the move blocks (insufficient qty), narrated as a refused sale.
7. **Disposition shift.** Do something that should change how a figure regards you (rob its shrine,
   help it). Expect a `_.set` on `disposition` (or a faction standing `_.add` if it's affiliated) —
   a **single** coarse change, not per-turn drift. The `Present:` line reflects it next turn.
8. **Rewind consistency.** Swipe / delete a turn that promoted, demoted, or killed a figure. State
   must track exactly (no orphaned mob, no doubled agent, wounds/goods consistent) — same rewound
   tree as everything else.
9. **§16 tone.** Over the session: do merchants act like people with their own ends (not service
   kiosks)? Do NPCs avoid handing out missions / nagging? A figure who wants something should be
   fiction the player may take up — never an obligation the game asserts.

## Known / expected

- **`Present:` vs `Figures:`** are two views of the same agents: `Present:` (ids, roles, stock,
  faction standing) is in `[CURRENT STATE]` for the MODEL and is NOT darkness-gated; `Figures:`
  (names + one flag) is the player-facing footer line and IS lit-gated. An engaged figure appears
  under `Combat:` only — never in both.
- **Occupant display in the viewport/panels is deferred** (M7 lock is persisted now; showing
  "who is here" as a portrait is a later mobile-shell/display decision). The map hover's
  engaged-occupant filter is also deferred (a hover tooltip; the load-bearing lines filter).
- **Map hover** lists figures for VISITED rooms only.
- Bug attribution: this branch adds `occupants[]` + its lifecycle/renderers/preset teaching on top
  of `main`. No parser/store/runtime/rewind/display changes — any UI-shell or state-restore
  weirdness is pre-existing, not this branch. Independent of the goals/condition-expiry work.

## If it breaks

Occupants are additive + defaulted — a pre-occupants save reads `occupants:[]` and plays exactly as
before, so worst case is reverting to the previous `dist` + preset. No schema field any prior
system reads was changed; the engine passes (deaths/flights) only fire on the explicit
`status:'dead'`/`'fled'` marks, so a model that never emits them behaves like today.
