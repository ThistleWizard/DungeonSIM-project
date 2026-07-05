# Spec — script-owned condition expiry (`applyConditions`)

**Branch:** `condition-expiry`, off wherever the class-cartridge CONTENT lives when building
starts (the spec edits `library.ts` rules-text authored on `class-cartridges`; if that branch is
not yet merged, branch from it and rebase after the merge — the engine work itself only touches
`main` files). Standalone deterministic-engine work, the queued follow-up to the class-cartridge
live-test. **Status: spec'd, not implemented. Build test-first** (the applier is the pure core).

**One-line scope:** three additive fields on `ConditionSchema` (`ticks` gains a default; new
`group` and `until`), one new script-owned post-apply pass in `applier.ts` that decrements
turn-timed conditions by the `meta.turn` delta, reaps them at 0, and enforces mutually-exclusive
groups (stances); small rendering touches so a timed condition shows its clock and an expiry is
never silent; one new preset rule (~5 lines) + cartridge rules-text simplifications.

---

## 1. The gap (observed live, class-cartridge testing 2026-07-04)

Conditions are the one piece of tracked state whose LIFECYCLE is still entirely the model's
problem. `ConditionSchema` is `{ name, ticks: int|null }` — `ticks` was designed as a countdown
("null = until-cured", `src/schema.ts:22-25`), the mage/cleric cartridges already teach seeding
miscast conditions with `ticks:n`, and both renderers already display it (`inject.ts:48` shows
`name(ticks)`, `sheet.ts:82-94` shows a chip with the count or `∞`) — **but nothing anywhere
decrements `ticks` or removes a condition at 0.** The fighter cartridge says it outright:
"conditions do not auto-expire yet" (`src/library.ts:87`), and works around it by making every
shipped condition `ticks:null` with hand-choreographed `_.remove` instructions.

That workaround exposed, in live play, that conditions actually have FOUR distinct lifecycles,
and today all four ride on model memory:

| lifecycle | live example | what ends it | who should end it |
|---|---|---|---|
| **turn-timed** | a poison, a miscast hex seeded `ticks:3` | the clock | **the script** (it owns clocks) |
| **trigger-based** | `hidden` (thief) | a fiction event: attacking, noise, light | the model (it adjudicates fiction) |
| **trigger-with-gate** | `winded` (fighter, post-Second-Wind) | a specific extended action: a real rest | the model (same — a rest is fiction) |
| **until-replaced** | `stance: guarded` / `aggressive` / `braced` | inserting another member of the set | **the script** (set-exclusivity is mechanics) |

The failure mode is the same one that motivated `applyLight`, `applyDeaths`, and
`applySkillRanks`: bookkeeping with no fictional salience gets forgotten. A model that seeds
`ticks:3` never counts it down (the count is displayed and just sits there — exactly like skill
marks sat at 5/5 forever); a model told "emit the `_.remove` the same turn" under combat load
drops it (the same load that used to drop the whole `<UpdateDungeon>` block); a stale `hidden`
or a doubled stance then silently corrupts every subsequent adjudication that reads the
conditions line. The through-line of every post-apply pass applies verbatim: **the model decides
what happens; the script does the arithmetic and the invariants.** Clocks are arithmetic.
Set-exclusivity is an invariant. Fiction triggers are neither — they stay with the model.

## 2. Schema (§3-style additive fields; old saves parse unchanged)

```ts
export const ConditionSchema = z.object({
  name: z.string(),
  // Turn-timed countdown. The MODEL seeds it once (an adjudicated event: the poison takes
  // hold, the blessing lands); the SCRIPT decrements it by the meta.turn delta each apply and
  // removes the condition at 0. null (default) = not turn-timed: the model owns removal.
  ticks: z.number().int().nullable().default(null),
  // Mutually-exclusive set id (e.g. 'stance'). At most one condition per group survives an
  // apply: the script keeps the LAST-inserted member and reaps the rest, visibly. '' = none.
  group: z.string().default(''),
  // For model-owned conditions: a short human-readable statement of what removes it
  // ('you attack, make noise, or are caught by light'; 'an extended rest'). Rendered into
  // [CURRENT STATE] so the removal rule travels WITH the state instead of relying on a
  // cartridge section that may not be loaded. Advisory text — the script never parses it.
  until: z.string().default(''),
});
```

**Decisions, with reasoning:**

- **Keep `ticks`; do not rename to `turns_remaining`.** It is the established name across the
  whole surface: `RoomEffectSchema.ticks`, the preset's rule 1 ("prefer `_.add` for
  HP/marks/charges/ticks"), both renderers, and — decisively — the mage and cleric cartridge
  rules-text already SHIPPING the exact grammar `_.insert('player.conditions', {name:'...',
  ticks:n})`. Renaming buys clarity worth one comment line and costs a breaking migration plus
  preset/cartridge churn. The comment carries the semantics.
- **`ticks` gains `.default(null)`.** Today `ticks` is required-but-nullable, which means a
  model emitting `_.insert('player.conditions', {name:'hidden'})` without the field produces a
  tree that fails `safeParse` on the next `loadDungeon` and rides the "kept as-is" warn path
  (`store.ts:46-54`) until repaired. That is a latent robustness bug fixed additively: with the
  default, a bare insert parses as an ordinary model-owned condition. Old saves all carry
  explicit `ticks` (the cartridges force it), so nothing re-reads differently.
- **No `kind` enum.** An explicit `kind: 'timed'|'trigger'|'until-replaced'` was considered and
  rejected: it is fully derivable (`ticks != null` ⇒ timed; `group != ''` ⇒ grouped; else
  model-owned), and an enum the model must emit CONSISTENTLY with the other fields creates a new
  desync surface to police (`kind:'timed'` with `ticks:null` — now what?). Derived semantics
  cannot disagree with themselves. This mirrors the sprite system's choice to derive selection
  rather than store it.
- **`group` is an explicit field, not a name-prefix convention.** The shipped stances happen to
  be named `stance: guarded` etc., and keying exclusivity off the `stance: ` prefix was
  tempting (zero new fields). Rejected: it hard-codes one cartridge's naming into the engine,
  and the mechanism is generic — a future `blessing`/`curse`/`form` set should get exclusivity
  by declaring `group`, not by petitioning for a new magic prefix. Content stays content.
- **`until` is advisory prose, deliberately un-parsed.** A trigger-based condition needs the
  model to know what removes it *at removal time*, possibly many turns after the inflicting
  cartridge section scrolled away or (for region-inflicted conditions) unloaded. Putting the
  removal rule in the state itself makes the state self-describing — the same reason the
  injected inventory line shows `(lit, 12 left)`. Any attempt to make `until` machine-actionable
  (trigger DSLs, event matching) crosses the division of labour: "the thief attacked" and
  "caught by light" are fiction adjudications. Considered and rejected: auto-removing `hidden`
  when `light` becomes non-null — a carried lantern vs. a glow in the next room vs. a shuttered
  lamp is a judgment call, not arithmetic.
- **Combinations are legal.** A grouped condition may also be timed (`{name:'stance: enraged',
  group:'stance', ticks:5}` — a berserk that runs out); the pass handles both independently.
  Nothing shipped needs it, but nothing forbids it and the code is simpler without the check.

All three fields are additive + defaulted: a pre-expiry save parses unchanged, and its existing
`ticks:n` conditions simply **start counting down on the first post-upgrade turn** — which is
the fix, not a regression (they were frozen before).

## 3. The pass — `applyConditions(d, turnDelta, ctx)` in `src/applier.ts`

Pure, mirroring `applySkillRanks` in shape and tolerance (typeof-guards, never throws, operates
on the already-cloned tree). Three steps, in order:

1. **Group exclusivity sweep.** For each `group != ''` represented more than once in
   `player.conditions`, keep the LAST occurrence in array order and remove the others, logging
   each removal: `` `stance: braced ended (replaced by stance: guarded)` ``.
2. **Decrement.** If `turnDelta > 0`, subtract it from every condition with numeric `ticks`
   (floor at 0). Multi-turn extended actions (a rest that advances `meta.turn` by 5) burn 5
   ticks — correct for free, exactly like torch fuel.
3. **Reap.** Remove every condition whose `ticks` is now ≤ 0, logging each:
   `` `condition 'poison' has run its course` ``. This also covers a model seeding `ticks:0`
   or a negative value (reaped on the next apply, visibly, instead of lingering as garbage).

**Semantics of the count (decided, consistent with light):** a condition seeded `ticks:3` on
turn T is decremented in the SAME apply if `meta.turn` advanced that turn, i.e. "N ticks
counting the turn it lands", identical to a fresh `fuel:20` conjured light. Consistency with
the existing clock beats off-by-one aesthetics, and the preset line teaches it in five words
("counts this turn"). Exempting fresh inserts would require diffing against the input tree —
machinery for a distinction no player will feel.

**Why the group guard is script enforcement, not model discipline** (the question the design
had to settle, cf. the sanctioned factions-clamp precedent): "one stance at a time" is a
mechanical invariant whose violation is *silent and compounding* — two live stances stack
contradictory modifiers into every subsequent combat adjudication, and nothing in the fiction
surfaces the error. That is precisely the class of bug §5 exists to kill (compare: an
uncapped faction standing quietly breaking threshold words). The enforcement is five lines,
pure, and **self-healing**: a save that already carries a doubled stance repairs itself on the
next apply. The current cartridge choreography ("emit the `_.remove` plus the new insert")
remains legal — an explicit remove just leaves the sweep nothing to do — so an obedient model
loses nothing and a forgetful one is corrected visibly. Doing it as a sweep in the pass rather
than a guard inside `applyInsert` keeps the verb appliers untouched, makes ordering trivially
deterministic ("last in array wins" — inserts append, so the newest stance is last), and gets
idempotence and rewind-correctness by construction.

**Placement in the post-apply order:** verbs → `applyDeaths` → `applyLight(turnDelta)` →
**`applyConditions(turnDelta)`** → `applySkillRanks`. Formally the order is irrelevant today —
the four passes touch disjoint subtrees (`combat.mobs`+`contents` / items+`light` /
`player.conditions` / `player.skills`) — but it is worth fixing deliberately: immediately after
`applyLight` so the two `turnDelta` consumers sit adjacent and share the one computed delta
(the existing `Math.max(0, newTurn - oldTurn)` at `applier.ts:647-649`, hoisted above both
calls), and before `applySkillRanks` only because the file reads player-state passes toward the
end. If a future coupling appears (e.g. a condition that must see post-burn light state), this
documented order is the contract to reason against.

**The script/model line, restated per lifecycle (the preset and cartridges must say the same):**

- **Turn-timed** (`ticks:n`): the model SEEDS the clock once, as an adjudicated event, and may
  RE-SEED it (a fresh dose of poison resetting the count is a fiction judgment — one
  `_.set('player.conditions.poison.ticks', old, new)`, which the id-keyed path resolver already
  supports). The model never decrements and never removes — the script reaps at 0. Exactly the
  fuel contract.
- **Trigger-based / gated** (`ticks:null`, ideally with `until`): the model removes via the
  existing `_.remove('player.conditions', '<name>')` when the fictional trigger occurs. The
  script cannot own this without adjudicating fiction; `until` keeps the trigger visible so the
  model's job is recognition, not recall.
- **Until-replaced** (`group`): the model just inserts the new member; the script retires the
  old one, visibly. Explicit removes stay legal (dropping a stance entirely, with no
  replacement, is still the model's `_.remove`).

## 4. Rendering & surfacing (visible, never silent)

- **`inject.ts`** — the conditions fragment of the sheet line becomes: `name(N)` for timed
  (unchanged — already shipped), `name [until: <text>]` for a condition with non-empty `until`,
  bare `name` otherwise. This is the load-bearing surface: it is what the model reads when
  deciding whether `hidden` still holds and what would break it.
- **`sheet.ts`** — the condition chip keeps its count (`3` / `∞`); a non-empty `until` renders
  as dim small text inside the chip (the same `C.dim` treatment the skill `marks/needed`
  fraction gets). Timed conditions therefore tick down visibly on the sheet every turn, the
  exact mirror of the Light line's `(N left)`.
- **Expiry is announced through `delta_log`**, like every script-side event (`torch burned
  out`, `rank up: melee → rank 2`, `goblin slain`): `condition 'poison' has run its course`,
  `stance: braced ended (replaced by stance: guarded)`. Nothing is ever removed without a log
  line.
- **Footer: untouched.** The footer is room-state (`Light`/`Exits`/`Here`); conditions are
  sheet-state and already absent from it. No change.
- **Known limit, accepted (same as light):** `delta_log` is not injected, so the model learns
  of an expiry by the condition vanishing from the next turn's `[CURRENT STATE]` — it may not
  narrate the moment the poison lifts. The light economy shipped with the identical gap
  (burnout is a log line; the model sees `Light: none` next turn) and it has not hurt live
  play. A general fix (a one-line `[LAST TURN]` digest in the injection) is deferred below
  rather than special-cased here.
- **Free win worth a test:** condition-triggered cartridges (`{kind:'condition'}` axis) select
  derived-only from `player.conditions`, so a reaped condition's `[CONDITION RULES]` section
  drops from the injection the same turn, automatically. No cartridge code changes.

## 5. Rewind-correctness (by construction — confirm, don't build)

`applyConditions` runs inside `applyCommands`, a pure function of (input tree, commands); the
turn delta is computed from the same two trees. Every M5 path already snapshots the POST-apply
dungeon per message/swipe and restores whole trees: a regenerate rolls chat scope back to the
pre-turn baseline and the re-run recomputes the identical decrement; a delete restores the
predecessor's snapshot with the old `ticks` values intact; a swipe restores that swipe's own
post-apply tree. There is no per-condition timestamp, no wall-clock, no state outside the tree
— so there is nothing new for rewind to get wrong. This is the same argument that made the
light economy and skill roll-over rewind-safe with zero rewind-specific code, and the test plan
pins it with one store-level regenerate test rather than a new mechanism.

The group sweep is likewise pure and idempotent (a settled tree passes through unchanged), so
re-applying a message after a rewind cannot double-fire it.

## 6. Preset teaching (`tools/build-phase2-preset.py`, regenerate as always)

One new numbered rule in `MUTATION_PROTOCOL` (slots in as rule 9, immediately after rule 8's
"LIGHT IS SCRIPT-OWNED", whose shape it copies), ~5 lines of always-on cost:

> 9. CONDITIONS HAVE LIFECYCLES. A condition is `{name, ticks, group, until}` in
> `player.conditions`. TIMED (a poison, a spell that runs out): seed `ticks:<N>` once — the
> script counts it down (counting this turn) and removes it at 0; you NEVER tick it down or
> remove it (re-seed `ticks` only if the fiction renews it, e.g. poisoned again). EVENT-ENDED
> (hidden, winded): seed `ticks:null` plus `until:'<what ends it>'`, and YOU emit
> `_.remove('player.conditions', '<name>')` the moment that happens — the script cannot see
> the fiction. EXCLUSIVE SETS (stances): give members the same `group:'<set>'`; inserting a
> new member automatically retires the old one.

Cartridge rules-text touches in `src/library.ts` (CONTENT, not engine — ship in the same
branch since they exercise the new fields):

- **fighter** — stance inserts gain `group:'stance'`; the "Switching or dropping a stance is
  `_.remove(...)` (plus the new insert)" choreography simplifies to "take the new stance and
  the old one ends itself; dropping to no stance is `_.remove`"; delete "NEVER tick them down"
  and the stale "conditions do not auto-expire yet" comment. `winded` gains
  `until:'an extended rest'`.
- **thief** — `hidden` gains `until:'you attack, make real noise, or are caught by light or a
  search'` (the removal instruction itself stays — the model still owns the remove).
- **mage / cleric** — no text change needed: their miscast grammar (`ticks:n`) is already
  correct and now actually works.

Chargen seeding, the region cartridge, and everything else: untouched.

## 7. Modules, tests, sequence

**Touched (no new modules — the pass lives with its siblings):**
`src/schema.ts` (three `ConditionSchema` field changes), `src/applier.ts` (`applyConditions` +
its call, hoisting the shared `turnDelta`), `src/inject.ts` + `src/sheet.ts` (until/count
rendering), `src/library.ts` (fighter/thief text, above), `tools/build-phase2-preset.py`
(+ regenerated `DungeonSIM-Phase2.json`), `tests/applier.test.ts` (or a split
`tests/conditions.test.ts`), `tests/schema.test.ts`, `tests/inject.test.ts`,
`tests/sheet.test.ts`, `CLAUDE.md`, `DungeonState-Design.md` §15.

**Test plan (written first):**

1. Schema: a pre-expiry save (`{name, ticks}` only) parses unchanged; a bare
   `{name:'hidden'}` insert now parses (`ticks:null, group:'', until:''`).
2. Decrement: `ticks:3`, turn delta 1 → 2; delta 3 → reaped; delta 0 → untouched.
3. Reap at zero is visible: condition gone AND the delta_log line present.
4. `ticks:null` conditions are never decremented or reaped, at any delta.
5. Seeded `ticks:0` (and negative) reaps on the next apply, with the log line.
6. Multi-tick turn (extended action advancing `meta.turn` by 5) burns 5, mirroring fuel.
7. Group sweep: inserting a second `group:'stance'` member retires the first, keeps the last,
   logs the replacement; three members → one survivor; distinct groups don't interact;
   `group:''` conditions never interact; explicit remove+insert (the old choreography) still
   works with nothing double-logged.
8. Grouped+timed combination decrements normally and reaps normally.
9. Idempotence: a settled tree at delta 0 passes through byte-identical (deep-clone discipline;
   rest of tree untouched — the standard pass test).
10. Pass order: a turn that marks a death, burns light, expires a condition, and ranks a skill
    lands all four correctly in one apply.
11. Cartridge integration: a condition-triggered cartridge's section disappears from
    `renderInjection` on the turn its condition is reaped.
12. Rendering: inject shows `name(N)` / `name [until: …]` / bare name; sheet chip shows the
    dim `until`.
13. Store/rewind: regenerate re-applies to identical `ticks` (no double-decrement) — the
    existing no-double-apply test pattern with a timed condition in the fixture.

**Sequence:** schema (+tests) → `applyConditions` (+tests, the bulk) → rendering (+tests) →
library text → preset rule + regen → docs → live-verify handover (poke list: seed a 3-tick
condition and watch it count down and announce; stance switch without an explicit remove;
`winded` blocks Second Wind until a rest and survives a swipe; delete-then-rerun a
decrement turn).

## 8. Deferred, with recommendations

- **`[LAST TURN]` digest in the injection** — one line surfacing script-side events
  (burnouts, expiries, rank-ups, corpse drops) so the model can narrate them the turn they
  happen instead of noticing state deltas. General fix for a gap three engines now share;
  recommend as its own small slice (it touches only `renderInjection` + a `delta_log` filter),
  after live play confirms the gap is actually felt for conditions.
- **Room `effects` expiry** — `RoomEffectSchema` has the identical `{name, ticks|null}` shape
  and the identical frozen-clock gap. Deliberately out of scope: no shipped content writes room
  effects yet, and doing it now means testing a surface nothing exercises. When content arrives,
  it is the same pass extended over `rooms.*.effects` (all rooms, like the light burn — a
  lingering smoke cloud dissipates whether or not the player is there); budget an hour.
- **Script-visible trigger hints** (machine-readable `until`) — rejected above for crossing the
  fiction line; revisit only if live play shows the model chronically failing to fire removals
  *with* the `until` text in front of it. The escalation path would be preset wording first,
  never a trigger DSL.
- **Per-condition potency/intensity** (poison that deals damage each tick) — over-modeling
  today; damage-over-time is currently the model's `_.add('player.hp.cur', -n)` each turn,
  which is fine while it is also narrating each tick. If a script-owned DoT is ever wanted, it
  is an additive `per_tick_hp: int` the same pass applies — the schema shape here doesn't
  block it.
- **Condition stacking/refresh policy** (two poisons of the same name) — `_.insert` can create
  duplicates today for ANY condition; the group mechanism deliberately isn't used to dedupe
  same-name conditions (a name is not a group). Live play hasn't produced the bug; if it does,
  recommend a same-name refresh rule in the pass (keep max ticks) over an insert guard.
