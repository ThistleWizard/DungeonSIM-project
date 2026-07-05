# DungeonState — Goals milestone: scoping spec (v1 slice)

*Answers to the design questions in `DungeonState-goals-BRIEF.md` §3, with reasoning. The
brief's §4 rails are assumed throughout and not restated. The locked design (root `goals`
home, recorded-from-play, two step kinds, v1 model-marked / v2 script-verified, grail spine
in v1) is taken as given; this spec decides everything inside it.*

**One-line scope:** a root `goals` record the model writes FROM PLAY through existing verbs;
steps carry an optional data-only `observe` predicate (a discriminated union over tracked
state) that v1 tests prove and a deferred v2 post-apply pass will evaluate; the grail spine
ships as authored CONTENT (`src/spine.ts`) seeded at chargen as a rumor, its win a
simultaneous two-predicate conjunction (`isGoalWon`, pure, shipped but unwired); open goals
inject as a `[GOALS]` section whose header text IS the §16 license-to-ignore; the legacy
`quest` array (and its §16-hostile `Quests:` inject line) is removed, migration-tested. Zero
applier changes.

**Build assumption, flagged up front:** the *build* composes with the `class-cartridges`
branch (not yet merged to `main` as of this writing) at two seams — `renderInjection`
composition and chargen STEP 2 seeding (§9). The spec is written against `main` + that
assumed merge; if the merge hasn't happened at build time, build against `main` as it stands
and re-flag.

---

## 1. Schema shape — what a goal is, what a step is (§3.1)

**A goal is a recorded intention with provenance.** Not a task the game issued — a thing the
player is chasing, written into tracked state at the moment it arose in the fiction (a
precept sworn, a deal struck, a rumor overheard, a declared intention). **A step is the
model's decomposition of a goal as it becomes concrete in play** — steps are appended when
the fiction makes them real ("the warren-chief holds the seal" becomes a step only once
learned), never pre-planned as a checklist. A goal with zero steps is legal and normal (a
bare declared intention).

```ts
// The machine-checkable predicate a future v2 pass evaluates (see §3). Pure data,
// no functions — exactly the CartridgeTrigger / SpriteEntry discipline.
type Observable =
  | { kind: 'item'; id: string; qty?: number }              // inventory holds id (>= qty)  — obtain
  | { kind: 'corpse'; of: string }                          // a kind:'corpse' item whose id starts with `of` exists in any room — kill
  | { kind: 'reach'; room: string }                         // player.location === room     — reach
  | { kind: 'depth'; min?: number; max?: number }           // current room's depth in range — descend/ascend
  | { kind: 'standing'; faction: string; at_least?: number; at_most?: number }; // factions.* threshold

interface GoalStep {
  id: string;                  // stable snake_case, addressable via the id-keyed array resolver
  text: string;                // what pursuing it means, in play terms
  status: 'open' | 'done';     // v1: model-marked via _.set (old-value-guarded)
  observe: Observable | null;  // null = model-marked step; non-null = v2-verifiable
}

interface Goal {
  id: string;                  // record key, duplicated inside for render convenience
  text: string;                // the intention, one sentence
  source: string;              // provenance: where in the fiction it came from ('' ok)
  status: 'open' | 'achieved' | 'abandoned' | 'failed';
  steps: GoalStep[];
  win: Observable[];           // [] = no machine win; non-empty = ALL simultaneously true => achieved (v2)
  notes: string;
}

// root:  goals: Record<string, Goal>   (default {})
```

**Why a record, not an array.** Three reasons, all learned elsewhere in this codebase:

1. **Idempotent authoring.** `_.assign('goals.<id>', {...})` on an existing key MERGES; an
   array `_.insert` re-emitted (a regenerate path, or plain model forgetfulness) would
   DUPLICATE. Rooms taught this — it is why the map graph is a record. Goals are exactly the
   kind of thing an eager model re-records.
2. **Native addressing.** `goals.find_brother.status` needs no array-id resolution; it is a
   plain record path like `rooms.R03.name`. (Steps INSIDE a goal stay an array — order is
   the decomposition's meaning — and `goals.<gid>.steps.<sid>.status` rides the applier's
   existing id-keyed array resolver, which walks the live tree generically at any depth.)
3. **The brief's own precedent.** The locked design says "the same pattern as `rooms` and
   `bestiary`" — both records. Unlike them, `goals` gets **no append-only guard**: a goal's
   status and steps are the mutable POINT of the structure, and the old-value check on
   `_.set` is the honesty mechanism (§3). Rewind is indifferent to the choice (whole-tree
   snapshots), so the record costs nothing there.

**Why four statuses.** `open | achieved | abandoned | failed` — `abandoned` (player-elected;
walking away) is deliberately distinct from `failed` (world-imposed; the thing foreclosed).
Making abandonment a first-class enum member, equal in standing with `achieved`, is a §16
move: the schema itself asserts that walking away is a legal outcome, not an error state
(§6). Re-opening an abandoned goal (`abandoned → open`) is legitimate — players change their
minds — so status is NOT terminal-guarded in v1 (a terminality guard for `achieved` is a v2
candidate, §10).

**What a goal deliberately does NOT carry:** no reward field, no XP field, no priority, no
deadline, no progress percentage. The format cannot express "quest reward" or "quest timer",
so the compulsion loop of a CRPG quest log is structurally unbuildable on it (§6).

## 2. The legacy `quest` array — REPLACED, removal migration-tested (§3.2)

**Decision: remove `QuestSchema`, the root `quest` field, and the `Quests:` line in
`formatStateBlock` (inject.ts:78–79). `goals` is the successor, not an extension.**

The facts that make removal safe and right:

- **Nothing ever wrote it.** The preset (Phase 1 and Phase 2, checked by grep) never teaches
  `quest` as a state path; no module writes it; only `formatStateBlock` reads it. It is a
  Phase-1 schema-draft leftover carried into M1. Real saves hold `quest: []`.
- **No save breaks.** `DungeonSchema` is a default (stripping) Zod object: a save that
  somehow carries a populated `quest` key still parses — the stray key is dropped from the
  normalized tree on the next read/write cycle, and `loadDungeon` never errors on unknown
  keys. This is proven by a migration test (§8): parse a fixture save WITH a populated
  legacy `quest` array; expect success, expect the rest of the tree byte-identical.
- **Keeping it would be a standing trap.** The applier is schema-agnostic — a dead `quest`
  field left in place is a wrong home the model (or a future author) can successfully write
  to, silently forking goal state across two structures. Two homes for one concept is the
  drift pattern this project exists to kill.
- **The name is §16-hostile.** "Quest" is the exact vocabulary the design forbids (§16:
  `ACTIVE QUEST: …` is the canonical BAD framing; the shipped cartridges say "the delvings
  are a SITUATION, not a quest", "the god is not a quest-giver"). The `Quests:` inject line
  is today the one §16-violating string in the codebase — deleting it is itself an
  anti-railroading fix, independent of goals.

**On the "additive schema only" rail:** the rail's substance is *no existing save breaks*,
and every prior additive field was additive because saves DEPENDED on the tree around it.
`quest` has zero dependents — no writer, no live reader, no data in the wild. Removal
satisfies the rail's substance and is guarded by the migration test above. (The maximally
conservative alternative — deprecate in place, tolerated-but-never-rendered — was rejected
because it preserves the wrong-home trap for no benefit; if the owner prefers it anyway, the
delta is three lines and the rest of this spec is unchanged.)

## 3. Observable steps, and the precise v1/v2 line (§3.3)

**The structure: the `observe` field, a data-only discriminated predicate union** (§1). Each
variant references tracked state by the ids the model already speaks: item ids
(`inventory`), corpse-id prefixes (the `applyDeaths` `<mob_id>_corpse` convention), room ids
(`player.location`), room `depth`, faction ids + the ±5-clamped standing. `null` means "no
machine predicate — model-marked forever", and is always legal.

**The v1/v2 line, drawn exactly:**

| | v1 (this milestone) | v2 (deferred) |
|---|---|---|
| Step/goal completion | Model emits `_.set('goals.<g>.steps.<s>.status','open','done')`; the existing old-value check flags fudging as `[DESYNC]` — visible, never silent | A post-apply pass (`applyGoals`, after `applyDeaths`/`applyLight`/`applySkillRanks`) evaluates `observe`/`win` against the tree and marks completion itself, logging `[GOAL] …` |
| `observe`/`win` predicates | Authored content only (the grail spine). **The preset does NOT teach the model to author observables** | Model may attach simple observables when recording (v1.1 preset teaching) |
| Predicate evaluator | `checkObservable(d, obs)` + `isGoalWon(d, goal)` ship in v1 as PURE, TESTED functions — called by tests only, wired to nothing | The same functions, wired into `applyGoals` |
| Applier | **Untouched** | One new post-apply pass |

Three decisions inside that line, each defended:

1. **v1 ships the evaluator but does not wire it.** The brief demands observable steps
   "carry enough structure that v2 can auto-verify them" — the only honest proof of that is
   executable: `checkObservable` exists, and tests drive the grail spine's predicates
   against fixture trees (not-won at chargen, not-won holding the artifact at depth 9, won
   at the threshold). Without the evaluator, "v2-sufficient" is untestable prose. It is
   ~40 pure lines; v2 becomes *wiring plus policy*, not *design a predicate language*.
   Crucially, **v1 correctness never depends on it**: nothing in the runtime calls it, so
   deleting it would break only its own tests.
2. **v1 does not teach the model to author observables.** Teaching the union costs always-on
   preset tokens and invites malformed unions from freeform JSON5 (which would flunk
   full-tree validation into `loadDungeon`'s kept-raw-and-warn path). Play-recorded goals in
   v1 are model-marked (`observe: null`) — which is also the honest default, since most
   organic goals ("learn what the dwarves are guarding") are not state-observable anyway.
   The structure is exercised end-to-end by the authored spine.
3. **Verification semantics are specified now so v2 slots in without schema change:** an
   observable STEP latches — the v2 pass marks it `done` the first post-apply turn its
   predicate holds, and done stays done (status is the latch, stored in the tree, so rewind
   restores it like everything else; a transient truth like a corpse later dragged away
   cannot un-complete a kill). A goal's `win` array is the opposite: ALL predicates must
   hold **simultaneously** on the same post-apply tree. This split exists because latching
   is wrong for wins — `reach R01` is true at chargen; only *holding the artifact at R01 at
   the same moment* is the NetHack win (§4). The `corpse` predicate is the acknowledged
   weakest (corpses are transient, id-prefix matched); model-marking remains the fallback
   for kills the predicate can't see, and v2's latch semantics absorb the transience.

## 4. The grail spine (§3.4)

**Content home: `src/spine.ts` — a new CONTENT module in the library.ts/pack.ts spirit**,
exporting two things:

- `GRAIL_ARTIFACT_ID = 'deep_prize'` — the **reserved item id**. This is the trick that
  makes the win representable before the finale is authored: the future endgame content, when
  it finally puts the artifact in play, MUST use this id for the item it inserts (documented
  in the module and the preset). The obtain-predicate references the id today; the fiction
  fills it in later. Write-once contract, same shape as the region-id index seam.
- `GRAIL_SPINE: Goal` — the pre-authored macro-goal, schema-parsed in tests:

```ts
export const GRAIL_SPINE: Goal = {
  id: 'the_prize_below',
  text: 'Something of great worth is said to lie at the deepest point of the dungeon; ' +
        'those who carried it back to daylight are the stuff of legend.',
  source: 'a rumor carried in from topside',
  status: 'open',
  steps: [
    { id: 'find_the_prize', text: 'Find the thing at the bottom and take it',
      status: 'open', observe: { kind: 'item', id: GRAIL_ARTIFACT_ID } },
    { id: 'bring_it_to_daylight', text: 'Carry it back up to the daylight of the threshold',
      status: 'open', observe: null },
  ],
  win: [
    { kind: 'item', id: GRAIL_ARTIFACT_ID },
    { kind: 'reach', room: 'R01' },
  ],
  notes: '',
};
```

The two shipped steps deliberately demonstrate BOTH step kinds (one observable, one
model-marked); the machine-checkable win lives in `win`, not in step 2, because "reach R01"
alone latches trivially at chargen — the win is the simultaneous conjunction (§3.3). `R01`
is the surface anchor because it is the one canonical surface interface that exists (the
preset's threshold room, always ambient-lit, `location` default); if the finale content
later authors an alternative egress, extending `win` semantics is its problem, additively.

**Seeding: preset chargen, exactly the caster-spell-seeding pattern.** Chargen STEP 2 in
`tools/build-phase2-preset.py` gains a block after the spells line: work the rumor into the
threshold narration *as something overheard topside* — then record it verbatim:

```
_.assign('goals.the_prize_below', { ...the exact GRAIL_SPINE object... });//rumor from topside
```

with the §16 rider in the same breath: *this is a rumor the character carries in, not an
assignment — after this seeding, never raise it unprompted; the player may ignore it for the
entire run.* `_.assign` skips the old-value check (correct for fresh state) and creates the
record key exactly like a room-add.

**The two authored copies (TS spine vs preset text) are locked together mechanically** by a
spine-sync test (§8): read the generated `DungeonSIM-Phase2.json`, pull the seed line out of
the chargen prompt, run it through the real `extractCommands` + `applyCommands` against
`emptyDungeon()`, and expect the resulting `goals.the_prize_below` to schema-parse and
deep-equal `GRAIL_SPINE`. The duplication seam every generated-preset feature has, but here
test-guarded across the language boundary — the preset cannot drift from the content module
without a red test.

**Smallest detectable win state:** `isGoalWon(d, GRAIL_SPINE)` — artifact in `inventory` AND
`player.location === 'R01'`, one post-apply tree. **Detection stays model-marked in v1**
(consistent with the v1/v2 line): the model can SEE both conditions in `[CURRENT STATE]`
(the `Carrying:` line and the current room) and the injected spine step text says what the
win is in words; it marks `status:'achieved'` under the old-value guard. The script
DETECTING it (auto-setting achieved + a `[GOAL]` delta_log line) is the first thing v2's
`applyGoals` does. What happens ON the win — the ascent, the finale, any `game.won` flag —
is deferred endgame content (§10); v1's obligation is representable + seeded + detectable,
and all three are test-proven.

## 5. Injection — a `[GOALS]` section, framing-first (§3.5)

**Yes, open goals surface every turn** — the whole failure mode being solved is "the thread
lives only in fading prose"; a goal the model cannot see is a goal it cannot honor, complete,
or (equally important) *choose to leave alone*. But only what drives adjudication earns
per-turn tokens, so:

- **Only `status:'open'` goals render.** Achieved/abandoned/failed goals stay in the tree
  (history for a future `/goals` renderer) and cost zero tokens.
- **One line per goal, terse:** goal text, then steps as `name — open/done` fragments. No
  progress ratios, no "2/3 complete" (§6). `observe` predicates never render — they are
  machine-facing; the model reads step TEXT.
- **No open goals ⇒ empty string ⇒ no section at all** — a goal-less run (chargen aside,
  there is always the spine, but a player who abandons it) pays nothing.
- **The section header IS the §16 framing** (§6) — the license text rides in-context exactly
  and only when goals exist.
- **Lifecycle grammar rides the section, not the always-on preset:** the two mutation lines
  the model needs while goals exist (mark a step/status; record abandonment) render as the
  section's last line — the cartridge trick (heavy teaching only when live) applied a second
  time. The always-on preset carries only the compact RECORDING rule (§6), because goals can
  arise anywhere.

Rendered shape (pure `renderGoals(d)` in `src/goals.ts`):

```
[GOALS — the player's own recorded intentions; the dungeon does not care]
These are things the PLAYER is pursuing, recorded from play — never assignments. Do not
remind, nudge, foreshadow, or reward attention to them; act on one only when the player
does. Walking away is always legitimate: when the player clearly lets one go, mark it
_.set('goals.<id>.status','open','abandoned');//player walked away — that is a valid ending.
- the_prize_below: Something of great worth is said to lie at the deepest point… (from: a
  rumor carried in from topside) [find_the_prize — open; bring_it_to_daylight — open]
Mark progress only when it truly happened: _.set('goals.<id>.steps.<sid>.status','open','done');//how
```

**Where it joins: `renderInjection` (store.ts), appended after the cartridge sections** —
`state + cartridges + goals`, still one string, one refresh path, so goals are rewind-correct
for free (per-turn AND every swipe/regenerate/delete path), the exact property the brief says
to respect. `formatStateBlock` itself is untouched except for DELETING the `Quests:` line
(§2). No runtime change at all: unlike cartridges, goals need no `deps` threading — the only
authored content (the spine) flows through the preset, not the script, so `createRuntime`'s
signature is untouched.

## 6. The §16 rail, structurally (§3.6)

The mandate (Design §16): eagerness + a tracked objective = a nagging DM; the battle is won
in the format and the injection framing, not in hoping. Six structural mechanisms, none of
which depend on model goodwill:

1. **No assignment channel exists.** The only entry paths into `goals` are the one-time
   chargen rumor and the model recording what ALREADY happened in play. There is no goal
   template library, no "available quests" list anywhere in state or content for the model
   to hand out. The always-on preset recording rule is written reactively — record when *the
   player* swears/agrees/declares, sparingly ("most turns record nothing" — the same
   discipline wording that live-verified on faction standing) — so the grammar itself has no
   imperative mood.
2. **Abandonment is a first-class terminal status**, schema-equal with `achieved`, and the
   injected header explicitly instructs marking it when the player walks away — the model is
   given the words (and the mutation) for letting go, which assistant-tuning does not supply
   on its own. Design §16's "GOOD framing" insight, made a permanent fixture.
3. **The schema cannot express obligation.** No reward, no XP, no deadline, no priority, no
   penalty field (§1) — so the format cannot represent "you must" or "or else", and a
   guilt-tripping quest log is not merely discouraged but unbuildable on this structure.
4. **The word "quest" is eradicated** — from the schema (§2), the injection (the `Quests:`
   line dies), and the goals preset touches. Vocabulary steers models; the §16-approved
   register (intentions, things pursued, situations) is the only one the format speaks.
   A test greps the rendered section for `quest` and fails on a hit.
5. **The license-to-ignore is in-context precisely when it is needed** — it renders as the
   `[GOALS]` header, so it cannot scroll out while goals exist, and costs nothing when they
   don't. Tests assert the header's license text verbatim (it is load-bearing, so it is
   pinned).
6. **Terse, flat rendering** (§5): no completion ratios, no ordering by "importance", no
   highlighting the grail above a player's own declared goal. Prominence is what triggers
   nagging; the section refuses to supply any.

And the spine itself is authored in that register: rumor-sourced, "said to lie", with the
never-raise-it-unprompted rider seeded into the chargen instruction (§4).

## 7. Schema draft (additive + defaulted; one removal, migration-tested)

```ts
// --- new, in src/schema.ts ---

export const ObservableSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('item'), id: z.string(), qty: z.number().int().min(1).default(1) }),
  z.object({ kind: z.literal('corpse'), of: z.string() }),
  z.object({ kind: z.literal('reach'), room: z.string() }),
  z.object({
    kind: z.literal('depth'),
    min: z.number().int().nullable().default(null),
    max: z.number().int().nullable().default(null),
  }),
  z.object({
    kind: z.literal('standing'),
    faction: z.string(),
    at_least: z.number().int().nullable().default(null),
    at_most: z.number().int().nullable().default(null),
  }),
]);

export const GoalStepSchema = z.object({
  id: z.string(),
  text: z.string(),
  status: z.enum(['open', 'done']).default('open'),
  observe: ObservableSchema.nullable().default(null),
});

export const GoalSchema = z.object({
  id: z.string(),
  text: z.string(),
  source: z.string().default(''),
  status: z.enum(['open', 'achieved', 'abandoned', 'failed']).default('open'),
  steps: z.array(GoalStepSchema).default([]),
  win: z.array(ObservableSchema).default([]),
  notes: z.string().default(''),
});

// --- on the root DungeonSchema ---
goals: z.record(z.string(), GoalSchema).default({}),   // NEW — old saves read back {}

// --- removed (§2) ---
// QuestSchema; the root `quest` field; inject.ts's `Quests:` lines.
```

`GoalSchema` parses the model's minimal recording shape (`{id, text}` alone) into a fully
defaulted goal — the model never needs to emit `steps: []`/`win: []` boilerplate. Depth in
the `depth` predicate is the **current room's** `depth` (falling back to `meta.depth` when
the room is unmapped) — the room stamp is the truer "where you are", same reasoning as the
region trigger.

**Applier: zero changes.** The record home needs no guard (mutability is the point; honesty
is the old-value check); `resolvePath` already resolves `goals.<gid>.steps.<sid>.status`
(record segments pass through, the steps array id-resolves); `_.assign('goals.<id>', {...})`
creates-or-merges with no new machinery. The cartridge spec needed one sanctioned touch (the
factions clamp) because standing is numeric and unbounded; goals have no numeric field to
clamp and their verify pass is explicitly deferred — so the sanctioned-touch allowance goes
unused, which is the strongest available evidence the design fits the existing engine.

## 8. Modules, tests, sequence

**New:** `src/goals.ts` (PURE logic: `renderGoals`, `checkObservable`, `isGoalWon` — mirrors
cartridges.ts); `src/spine.ts` (CONTENT: `GRAIL_SPINE`, `GRAIL_ARTIFACT_ID` — mirrors
library.ts); `tests/goals.test.ts`, `tests/spine.test.ts`.

**Touched:** `src/schema.ts` (goals family added; quest removed), `src/inject.ts` (`Quests:`
lines removed), `src/store.ts` (`renderInjection` appends `renderGoals`),
`tools/build-phase2-preset.py` (three touches: always-on recording rule; TASK 2 read-`[GOALS]`
clause; chargen grail seed) + regenerated `DungeonSIM-Phase2.json`, `tests/schema.test.ts`,
`tests/inject.test.ts`, `tests/store.test.ts`, `CLAUDE.md`, `DungeonState-Design.md` §15/§16.
**Untouched:** `src/applier.ts`, `src/runtime.ts`, `src/cartridges.ts`, `src/library.ts`.

**Test plan (written first):**

- *Schema* — `emptyDungeon().goals` is `{}`; a pre-goals save parses unchanged; **migration:**
  a fixture save WITH a populated legacy `quest` array parses successfully, the stray key is
  stripped, everything else byte-identical; `GoalSchema` fills defaults from the minimal
  `{id, text}` recording shape; each `Observable` variant round-trips.
- *goals logic* — `renderGoals`: no open goals ⇒ `''`; open goals render text + source +
  terse steps; terminal goals omitted; header carries the license text verbatim; the string
  `quest` never appears (case-insensitive); lifecycle grammar line present when goals render.
  `checkObservable`: each variant true/false (item incl. qty, corpse prefix match across
  rooms, reach, depth range incl. room-depth-with-meta-fallback, standing both bounds);
  missing/malformed state ⇒ `false`, never throws (loadDungeon's kept-raw tree). `isGoalWon`:
  empty `win` ⇒ false; conjunction; **simultaneity** (reach-true + item-false at chargen ⇒
  false; item-true at depth 9 ⇒ false; both ⇒ true).
- *spine* — `GRAIL_SPINE` parses under `GoalSchema`; `win` references `GRAIL_ARTIFACT_ID` +
  `R01`; the end-to-end fixture walk above runs against the actual spine object; the rules
  text contains no imperative framing (spot words: `must`, `should`, `your quest`).
- *applier (regression, no new code)* — `_.assign('goals.<id>', {...})` creates; a re-emitted
  assign merges rather than duplicating; `_.set('goals.<g>.steps.<s>.status','open','done')`
  resolves and applies; a fudged old value fires `[DESYNC]` (the v1 guard, proven);
  `abandoned` and re-open both apply.
- *store/inject* — injection contains `[GOALS]` when an open goal exists and omits it when
  none; section order is state → cartridges → goals; the `Quests:` line is gone even when a
  stray legacy `quest` value is present in the raw vars.
- *rewind* — goals ride the snapshot: apply a goal-recording turn, snapshot, mutate again,
  restore the snapshot ⇒ pre-turn goals byte-identical (the brief's DoD proof).
- *preset (spine-sync)* — the generated preset's chargen seed line, extracted and run through
  the real `extractCommands` + `applyCommands` on `emptyDungeon()`, yields a
  `goals.the_prize_below` that schema-parses and deep-equals `GRAIL_SPINE`; preset contains
  the never-raise-it-unprompted rider; preset never teaches `observe` authoring.

**Sequence:** schema + quest removal (+migration tests) → goals logic (+tests) → spine
content (+tests) → inject/store threading (+tests) → preset generator + regen (+spine-sync
test) → docs → `HANDOVER-goals-livetest.md`.

## 9. Composition with `class-cartridges` (unmerged — flagged)

The build assumes `class-cartridges` has merged to `main`. The two seams, and one design
clarification the merge makes necessary:

- **`renderInjection` composition:** both branches extend the same function; goals append
  AFTER cartridge sections (state block stays the anchor opener). Trivial textual merge;
  the ordering test pins it.
- **Chargen STEP 2:** class-cartridges adds precept seeding next to spell seeding; goals adds
  the grail seed after both. The preset builder asserts anchor uniqueness — choose the goal
  seed's anchor so it cannot collide with the classes patch (verify at build time against
  the merged STEP 2 text).
- **Precepts are not goals — the content line.** A cleric's precepts (class-cartridges,
  `player.precepts` + faith favor) are standing CONSTRAINTS the god watches; goals are
  INTENTIONS the player pursues. A precept never auto-becomes a goal; a player may record a
  goal ABOUT a precept ("restore the desecrated shrine"), and only then does it enter
  `goals`. Documented in both content modules so future authors don't double-home.

If the merge has not landed at build time: build against `main` as it stands (nothing in v1
imports anything from the classes branch), note the two seams in the handover, and re-run the
preset generator after the merge so STEP 2 carries all three seeding blocks.

## 10. Deferred, with recommendations

- **v2 script auto-verify pass** — `applyGoals(d, ctx)` in applier.ts, LAST in the post-apply
  chain (after `applySkillRanks`; it must see the turn's corpses, light, and item moves).
  Policy already specified here so it is pure wiring: observable steps LATCH `done` on first
  post-apply truth; `win` arrays require simultaneous truth on one tree, then set
  `status:'achieved'`; every script mark logs `[GOAL] …` to delta_log (visible, like every
  other script-owned act). Candidate second touch at the same time: a terminality guard
  blocking `achieved → open` (abandoned stays re-openable by design). Justify both then, as
  the factions clamp was.
- **Depth-range cartridge trigger axis** — already on the cartridge deferred list; the grail
  makes it earn its keep (an "ascent" cartridge triggering on `depth <= 2` while
  `find_the_prize` is done is the natural NetHack-endgame-chase home). Recommend building it
  WITH the finale content, not before.
- **Endgame / grail-finale content** — author the artifact (MUST use `GRAIL_ARTIFACT_ID`),
  the deepest-room placement discipline, the ascent, and what the achieved-win means
  (narration ceremony; possibly a `game.won` flag — decide then, additively). Content task in
  the library/spine register, no engine work expected beyond the v2 pass above.
- **`/goals` renderer + Cabinet tab** — `registerView` precedent makes this an afternoon:
  render open goals with steps, and the terminal history (achieved/abandoned/failed) that the
  injection deliberately drops. The Cabinet's tabbed rail takes a Goals tab beside the Spells
  stub.
- **Model-authored observables (v1.1)** — teach the model to attach `observe` predicates when
  recording (probably only `item`/`reach`, the two it can't get wrong), so organic goals
  become v2-verifiable too. Gate on live evidence that model-marking actually fudges.
- **Goal scoping / anchoring** — if live play shows `[GOALS]` bloat (many open goals), add an
  optional `scope` (region/depth) so out-of-scope goals drop from the injection while staying
  tracked — the §16 threads design and the cartridge unload-on-exit pattern, reused. Not
  before the bloat is real.
