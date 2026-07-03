# DungeonState — §13 cartridge system: scoping spec (v1 slice)

*Answers to the open questions in `DungeonState-cartridges-BRIEF.md` §3, with reasoning. This is
the record of the design decisions; the brief's §4 rails are assumed throughout and not restated.*

**One-line scope:** a pure, data-driven cartridge library + selector that folds situationally-live
rules-text into the existing `[CURRENT STATE]` injection; three trigger axes (class / region /
condition), derived-only selection; three small additive schema homes (`player.spells`,
`factions`, `rooms.*.region`); exactly two authored cartridges (`class.mage`,
`region.dwarven_mines`) that both drive real engine mechanics through existing verbs.

---

## 1. The cartridge format (§3.1)

A cartridge is **pure data** — no functions, exactly like a `SpriteEntry`:

```ts
type CartridgeTrigger =
  | { kind: 'class'; match: string }       // player.class, case-insensitive equality
  | { kind: 'region'; match: string }      // rooms[player.location].region (new field)
  | { kind: 'condition'; match: string };  // any player.conditions[].name, case-insensitive

interface Cartridge {
  id: string;              // 'class.mage', 'region.dwarven_mines'
  title: string;           // header line of the injected section
  trigger: CartridgeTrigger;
  rules: string;           // the payload: rules-text injected verbatim under the header
  factions?: string[];     // faction ids whose LIVE standing renders under the rules
  showSpells?: boolean;    // render player.spells under the rules (caster classes)
}

interface CartridgeLibrary { id: string; name: string; cartridges: Cartridge[]; }
```

**Why data-only, with declarative dynamic sections.** The brief's own framing — "the trigger is
DATA, the payload is RULES" — plus the pack.ts precedent. A tempting alternative was an optional
`dynamic?: (d: Dungeon) => string` hook per cartridge; rejected because it moves logic into
content (untestable per-cartridge, and a future JSON-manifest library couldn't carry it — the
DawnLike pack's manifest.json shows where libraries end up). The only *live* values v1 content
needs are faction standings and known spells, so those are two declarative flags the pure
renderer knows how to fill. A future cartridge needing a new dynamic section adds a flag to the
renderer (logic, tested) — not a function to content.

**Rendering.** Each live cartridge renders as a bracketed section in the same visual grammar as
the state block, with the trigger kind in the header so the model knows *why* the rules are live:

```
[CLASS RULES — The Arcane Arts]
<rules text verbatim>
Spells known: Light (1st), ...            ← showSpells

[REGION RULES — The Ironvein Delvings]
<rules text verbatim>
Standing: deep_dwarves +2 (tolerated), gravemaw_goblins -3 (hostile)   ← factions
```

Standing labels are a fixed threshold map (≤−3 hostile · −2..−1 wary · 0 neutral · +1..+2
tolerated · ≥+3 trusted) so the rules-text can reference the words, not the numbers. Missing
faction key renders as `0 (neutral)` — no seeding required.

**Library keying:** a flat array, selection by trigger match, deterministic in array order,
class → region → condition never enforced structurally (array order in the shipped library does
it). Multiple cartridges live at once is the normal case (a mage in the mines carries both).

## 2. The selection model (§3.2) — derived-only, no latching

`selectCartridges(d: Dungeon, lib): Cartridge[]` is a **pure function of the dungeon tree**. No
activation state is stored anywhere.

- **class** — `player.class` equality (case-insensitive). Class never changes after chargen, so
  derived selection IS a latch for free (§13's "trivial" case). Exact match, not substring: the
  four chargen classes are canonical strings; a freeform class ("Battle Mage") gets no cartridge,
  which is correct — a freeform concept was adjudicated its own kit, and substring matching risks
  false positives.
- **region** — the current room's new `region` stamp (`rooms[player.location].region`). Region-on-
  entry, region-off-exit: the cartridge is live exactly while the player stands in a stamped room.
- **condition** — any active `player.conditions[].name` matches. Ships as an axis with **no
  shipped content** (proven by tests only): it costs five lines, §13 names it, and it is the axis
  that *demonstrates* the system holds a library broader than what v1 authors.

**Why no latching.** The §13 caveat-1 answer, defended:

1. **Rewind-correctness is free only for derived selection.** The brief's §2 point: anything
   folded into the injected string refreshes on every rewind path for free *because it is a pure
   render of the tree*. A latch is mutable per-chat state; to survive swipe/regenerate/delete it
   would have to live inside the dungeon tree and be snapshot like everything else — buildable,
   but it buys nothing v1 needs.
2. **The flicker §13 warns about is mostly not real for these axes.** Class cannot flicker.
   Conditions don't flicker room-to-room — `cursed` persists until cured, and vanishing *on cure*
   is the correct behavior, not a bug. Region "flicker" happens only when the model forgets to
   stamp an interior room; the failure is one turn of missing rules-text while all actual STATE
   (faction standings, spells, items) persists in schema regardless — self-healing next turn, and
   the region cartridge's own rules teach the stamping discipline.
3. **Unload-on-exit is the point, not a defect.** Latching a region for the session reintroduces
   exactly the always-on context cost the architecture exists to kill.

Latching stays a documented later question for genuinely transition-triggered content (a
one-shot "as you first enter…" payload). Nothing shipped needs it.

## 3. Schema homes (§3.3) — three additive fields, and what deliberately has none

Tracked (the Elbereth line — only what touches tracked mechanics):

1. **`player.spells: SpellSchema[]` (default `[]`)** — `{ id, name, circle (int ≥1, default 1),
   notes ('') }`. Spells KNOWN are mechanical: they appear in the injected rules section, chargen
   seeds them, learning one is an `_.insert`, and the field is the schema home that later unblocks
   `/spellbook` (renderer explicitly out of scope per brief §6).
2. **`factions: Record<string, int>` (default `{}`)** — root-level, faction id → standing.
   Standing is the §13 "within-cartridge branching" state: it must persist, survive rewind, and be
   readable by the injection layer, so it is tracked. Root-level (not per-region) because factions
   can outlive a region (dwarves remember you above ground) and a record of ints is the smallest
   shape `_.add('factions.deep_dwarves', 1)` can drive with zero new machinery — the applier's
   existing "missing numeric path starts from 0" behavior means no seeding step exists to forget.
3. **`rooms.*.region: string` (default `''`)** — the trigger stamp, set at room creation via the
   room-add `_.assign` exactly like `ambient_light`/`depth`. NOT added to the mutable-room-fields
   whitelist: append-only discipline holds, no applier guard change, and a forgotten stamp on an
   already-created room is a one-turn cosmetic miss (see §2.2 above), not worth opening room
   mutability for.

**Deliberately NOT tracked (adjudicated prose):** spell slots / mana (casting cost is adjudicated
through the existing action-resolution engine — a failed Arcana check, HP, conditions; inventing a
mana pool is over-modeling a resource no other system reads), spell *effects* (they ride existing
homes: the Light spell is a lit `fuel` item, harm is `_.add` on HP, a hex is a condition), region
plot flags (free fiction; standing numbers carry the branching that matters), and per-faction
reputation ladders/perks (rules-text describes them against the standing thresholds).

**The one applier touch (the sanctioned borderline):** `clampForPath` gains `factions.*` →
clamp to **[−5, +5]**, test-first. Justification: the rules-text defines behavior at thresholds;
an eager model `+1`-ing repeatedly would otherwise inflate standing past meaning — the same reason
`hp.cur` clamps. Bounds exported from `schema.ts` (`FACTION_MIN/MAX`) so schema, applier, and
content quote one constant. No guards, no verbs, no other applier change.

## 4. Injection integration (§3.4) — fold into the existing block, thread like the pack

- `formatStateBlock` (inject.ts): **untouched.**
- New pure logic composes alongside it: `renderInjection` (store.ts) becomes
  `formatStateBlock(d) + '\n\n' + renderActiveCartridges(d, library)` — state block first (its
  header line stays the injection's opener, which the preset already anchors on), cartridge
  sections after.
- `createRuntime` gains `deps.library?: CartridgeLibrary` defaulting to `DEFAULT_LIBRARY`,
  threaded into `refreshInjection` — the exact `deps.pack` pattern.

**Why one injected prompt, not a second `injectPrompts` id:** a single string is a single refresh
path — per-turn AND every rewind branch stay correct with zero runtime rewiring (the brief's §2
"for free" clause). A second injection id would only earn its keep if cartridges needed a
different depth/role than the state block; nothing suggests they do, and if playtest says
otherwise it's a mechanical change later.

## 5. The content (§3.5) — one class, one region, both mechanically load-bearing

**`class.mage` — "The Arcane Arts"** (~18 lines of rules-text, `showSpells`). Chosen over
priest/fighter because §13 itself names the sharpest proof: *a cantrip that touches the light
economy*. The cartridge teaches:
- Casting known spells: routine minor effects at-will; anything risky resolves through the
  EXISTING action-resolution engine (Arcana), miscasts land as HP/conditions. No new mechanics.
- **Light** (the engine tie-in): casting conjures a glow the model emits as
  `_.insert('inventory', {id:'conjured_light_<n>', name:'conjured light', fuel:20, lit:true, ...})`
  — a fuel-bearing lit item, so the script-owned light economy burns it down, feeds the `Light:`
  line, and extinguishes it, all with zero new code. Spell duration IS the fuel mechanic.
- Learning spells from the world: `_.insert('player.spells', {...})` — the cartridge teaches its
  own mutation grammar, keeping the always-on preset thin.
- Freeform/ritual magic beyond the list stays adjudicated (Elbereth latitude), and the §16 line:
  magic is a tool the dungeon is indifferent to — never steer toward or away from casting.

**`region.dwarven_mines` — "The Ironvein Delvings"** (~22 lines, `factions:
['deep_dwarves', 'gravemaw_goblins']`). The §13-named candidate: factions + branching, and it
exercises the `factions` home end-to-end. The cartridge teaches:
- What the region is (worked-out delvings below depth ~3; a dwarf remnant holdfast; a goblin
  warren pressing in) and the **stamping rule**: every room authored inside it carries
  `region:'dwarven_mines'` in its room-add.
- Standing mechanics: `_.add('factions.<id>', ±1);//reason` on meaningful, witnessed/discovered
  acts only — rare and earned, never per-turn drift; script-clamped ±5; the threshold words and
  what each unlocks (hostility, wariness, trade, holdfast access).
- **§16 framing, verbatim discipline:** both factions pursue their own ends whether or not the
  player engages; siding, playing both, robbing both, and walking through are all legitimate; the
  conflict is a situation the delvings CONTAIN, not a quest — never nudge toward involvement.
- Regional flavor pointers into the existing bestiary tag vocab (goblin/hobgoblin humanoids,
  vermin; forge-glow `ambient_light` where apt).

Nothing else. No third cartridge, no pantheon, no second region, no lock/portal cartridges.

## 6. The preset teaching (§3.6) — three terse touches, generated as always

All via `tools/build-phase2-preset.py` (constants + one extended existing patch; regenerate):

1. **Obey injected rules** — one sentence in the `<mutation_protocol>` preamble + a clause in
   CRAWL_PIPELINE TASK 2: `[CLASS RULES]` / `[REGION RULES]` / `[CONDITION RULES]` sections
   injected alongside `[CURRENT STATE]` are the live rulebook for who/where the player is; honor
   them while present; they apply only while present.
2. **Chargen seeding** — CHARGEN STEP 2 gains one line: a class that knows spells (MAGE) also
   seeds each known spell via `_.insert('player.spells', {id, name, circle:1})`, Light suggested
   as a sound first pick (so the live-test path exists without railroading play).
3. **Region index + stamping** — extend the existing Room & Movement patch: deeper levels MAY
   hold authored regions (a one-line index: `dwarven_mines`, natural from depth 3+); introducing
   one is OPTIONAL (§16 affordance wording); if introduced, stamp its rooms with
   `region:'dwarven_mines'` — the full rules inject only while the player stands in a stamped
   room. The heavy content stays in the cartridge; the always-on cost is ~3 lines.

The region-id index is knowingly duplicated between preset and library (same accepted seam as the
species vocab in the sprite system — "need not be in lockstep": an unknown stamp simply selects
nothing).

## 7. Modules, tests, sequence

**New:** `src/library.ts` (format types + `DEFAULT_LIBRARY` — CONTENT, mirrors pack.ts);
`src/cartridges.ts` (pure logic: `selectCartridges`, `renderCartridges`,
`renderActiveCartridges`, standing labels — mirrors sprites.ts); `tests/cartridges.test.ts`.

**Touched:** `src/schema.ts` (three additive fields + `SpellSchema` + faction bounds),
`src/applier.ts` (the factions clamp in `clampForPath` only), `src/store.ts` (`renderInjection`
gains an optional `library` param), `src/runtime.ts` (`deps.library`, threaded),
`tools/build-phase2-preset.py` (+ regenerated `DungeonSIM-Phase2.json`), `tests/schema.test.ts`,
`tests/applier.test.ts`, `tests/store.test.ts`, `tests/runtime.test.ts`, `CLAUDE.md`,
`DungeonState-Design.md` §15.

**Test plan (written first):** schema — new fields default correctly and a pre-cartridge save
parses unchanged; applier — factions clamp both bounds, `_.add` initialises a missing faction
from 0, non-faction adds unaffected; selection — each axis hits and misses, case-insensitivity,
unstamped/unknown room → no region cartridge, empty/chargen-seed dungeon selects nothing,
multiple live at once, unknown trigger data never throws; rendering — rules verbatim under the
right header, standings with threshold labels (incl. missing key → neutral), spells list, no live
cartridges → empty string; store — injection contains a live cartridge's text and omits a dormant
one, state block still first; runtime — a custom `deps.library` flows into the injected prompt.

**Sequence:** schema (+tests) → applier clamp (+tests) → cartridges logic (+tests) → library
content → store/runtime threading (+tests) → preset generator + regen → docs → handover.

## 8. Deferred, with recommendations

- **Latching / transition triggers** — revisit only when a cartridge is authored that genuinely
  needs one-shot-on-entry semantics; store the latch inside the dungeon tree so rewind stays free.
- **`depth`-range trigger axis** — trivial to add (`{kind:'depth', min, max}`) but redundant with
  region stamps for shipped content; add when a cartridge wants it.
- **`/spellbook` renderer** — `player.spells` is the home it needed; wiring is a later task (brief §6).
- **JSON-manifest cartridge libraries** (third-party authoring, the DawnLike pattern) — the
  data-only format was chosen so this is a loader, not a redesign.
- **Faction standing on the character sheet / display panel** — natural M8 follow-up; out of scope.
