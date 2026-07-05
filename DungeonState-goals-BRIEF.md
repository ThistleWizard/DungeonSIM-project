# DungeonState — Goals / Quests milestone: OPEN BRIEF (for Fable)

*This is a brief, not a spec. It gives you the mission, the codebase facts, and the
non-negotiable rails. The DESIGN QUESTIONS in §3 are yours to answer — and your first
deliverable is a scoping spec that answers them WITH REASONING, exactly as the cartridge
system's `DungeonState-cartridges-spec.md` did. Build test-first only after the spec.*

---

## 1. The mission (what and why)

Give the dungeon **goals** — objectives the player is pursuing — without betraying the
founding principle (**the LLM narrates and adjudicates; it does not remember**) or the §16
anti-railroading tone (**the dungeon is an indifferent WORLD, not a STORYTELLER**).

The design has been **locked with the project owner** (do not relitigate it; scope and build
*within* it):

- **A root `goals` home, model-authored from fiction** — the same pattern as `rooms` and
  `bestiary`: the model writes goals into tracked state as they arise in play. Goals are
  **RECORDED FROM PLAY**, never handed out. Legitimate sources: a precept a cleric swears, a
  deity's charge, a deal struck with an NPC, a curse laid, a rumor overheard, or the player
  simply *declaring* an intention ("I'm going to find my brother's body"). **Abandonment is
  always legitimate** — a goal is a thing the player is chasing, not a task the game demands.
- **Steps decompose into two kinds.** *State-observable* steps resolve against tracked state
  the engine already holds: kill → a corpse in room contents (`applyDeaths` precedent),
  obtain → an inventory item, reach → `player.location` / `rooms.*.depth`, standing → a
  `factions.*` threshold. *Model-marked* steps (a ritual performed, a truth learned, a
  risky action resolved through the existing engine) are marked done by the model.
- **v1 = model-marked completion, guarded by the old-value check.** The model marks steps
  done; the applier's existing old-value-confirmation invariant (§5.4) exposes fudging as a
  visible `[DESYNC]`, never silently. **v2 (deferred) = a script auto-verify pass** that
  checks observable steps against the tree itself — the `applyDeaths` / `applyLight`
  post-apply-pass precedent. Scope v1; design so v2 slots in cleanly; do not build v2.
- **The grail spine ships IN v1.** A pre-authored macro-goal in the NetHack-Amulet mold:
  seeded at chargen as a **rumor** (not an assignment), win = **obtain the artifact AND
  return to the surface**, both observable (rides `rooms.*.depth`, and the deferred
  depth-range cartridge axis). The full *endgame CONTENT* (what the artifact is, the ascent)
  is a later content task — v1 needs the SPINE representable and detectable, not the finale
  authored.

Why this matters: goals are the last big "the model wants to remember a thread across a long
run" pressure that Phase 1's re-emitted prose handled and drifted on. Moving them into
validated, rewind-safe, script-observed state is the same anti-drift move that killed the
`<dungeon_state>` ledger.

## 2. Codebase facts (the seams you build on)

- **Schema is additive + defaulted, always.** Every field shipped since M1 (`ambient_light`,
  `region`, `spells`, `precepts`, `factions`, `depth`, `bestiary.*.tags`) was added with a
  default so a pre-existing save parses unchanged. `goals` must be the same: old saves read
  back the empty default. See `src/schema.ts`.
- **There is a legacy `quest` array already** at `src/schema.ts:240` —
  `QuestSchema = { id, text, done }`, root-level, defaulted `[]`, and *unused by any live
  system*. **Deciding its fate is one of your §3 questions**: reuse it as the goals home,
  replace it, or deprecate it in place. Whatever you choose, no existing save may break.
- **Model-authored-into-tracked-state is a proven pattern.** `rooms` and `bestiary` are both
  append-on-discovery records the model writes via mutation commands. Goals follow this. The
  applier resolves **id-keyed array paths** (`inventory.torch_1.lit`,
  `combat.mobs.<id>.hp_cur`) to concrete indices, so the model can address a goal or a step
  by id — an unresolved id is *blocked*, never corrupts the tree (`src/applier.ts`).
- **Post-apply passes are the v2 home.** `applyDeaths` (corpses) and `applyLight` (the
  light economy) run after `applyCommands`, computing script-owned truth from the tree. A v2
  goal auto-verify pass lives exactly here. Study them for the shape v1 should leave room for.
- **Injection composes in one place.** `renderInjection` (`src/store.ts:101`) is
  `formatStateBlock(d)` + the live cartridge sections — **one string, one refresh path**, so
  everything folded in is rewind-correct for free (per-turn AND every swipe/regenerate/delete
  path). If goals surface to the model each turn, this is where they join; `formatStateBlock`
  (`src/inject.ts`) is the state-block builder. A single injected string is why rewind costs
  nothing — respect that.
- **The preset is generated, never hand-edited.** Prompt strings live in
  `tools/build-phase2-preset.py`; change them there and re-run
  `python tools/build-phase2-preset.py` (it asserts anchor uniqueness). Mutation-command paths
  in the preset are relative to the dungeon root (no `dungeon.` prefix), matching the applier.
- **The cartridge library is the model for content-vs-logic split.** `src/library.ts`
  (CONTENT, pure data) ↔ `src/cartridges.ts` (PURE logic, selection + render). The grail
  spine is CONTENT and may want a home in that spirit.

## 3. The design questions — YOU decide, and JUSTIFY each in the spec

1. **Schema shape.** What is a goal, and what is a step? How is the observable-vs-marked
   distinction typed (a discriminated step union? an optional observable-predicate
   descriptor the future v2 pass reads?)? Record vs array (rewind/id-addressing implications).
2. **The legacy `quest` array** — reuse, replace, or deprecate. No save may break.
3. **Observable steps in v1.** v1 completion is model-marked, but observable steps carry
   enough structure that v2 can auto-verify them. What does that structure look like, and how
   does the model reference the tracked state a step observes (a room id, an item id, a
   faction id + threshold, a depth)? Draw the v1/v2 line precisely — v1 must not secretly need
   the verify pass to be correct.
4. **The grail spine.** How is the macro-goal seeded at chargen as a rumor (preset chargen
   seeding, like caster spell seeding), where does its CONTENT live (library-style?), and how
   are its two win conditions (obtain-artifact, return-to-surface) represented as observable
   steps? What is the smallest detectable "win" state — and does detecting it belong to the
   script or stay model-marked in v1?
5. **Injection.** Do goals surface to the model each turn, and if so how (a `[GOALS]` section
   folded into `renderInjection`)? Weigh always-on context cost against the model needing the
   thread present to pursue it. Only what drives adjudication earns per-turn tokens.
6. **The §16 rail, mechanically.** How does the format *structurally* prevent the model from
   nagging about goals or treating them as obligations — how do you keep "recorded from play,
   abandonment always legitimate" from eroding into a quest log that guilt-trips the player?

## 4. Non-negotiable rails

- **Additive + defaulted schema.** Pre-goals saves parse unchanged. No breaking change.
- **Pure + test-first.** New logic is pure functions unit-tested under Vitest, no ST
  dependency. Write the test plan in the spec; write tests before/with the code. All existing
  tests stay green; typecheck clean.
- **No new applier verbs, no engine rewrite.** Goals ride existing mutation grammar and,
  where observed, existing tracked state. A single sanctioned applier touch (a clamp, a
  post-apply pass stub) is allowed only if you justify it as the cartridge spec justified the
  `factions.*` clamp — and v1's auto-verify pass is DEFERRED, so probably you touch the
  applier not at all.
- **§16 anti-railroading is load-bearing, not decoration.** Framing goes in the rules-text
  and the format; the indifferent-world tone holds.
- **Ship-disciplined.** v1 slice only. Grail SPINE representable + seeded + detectable;
  grail FINALE content deferred. v2 script auto-verify deferred (designed-for, not built).
- **Branch off `main`.** Note: the *build* half assumes the `class-cartridges` branch has
  merged to main (goals compose with the cartridge injection). The **spec can and should be
  written now** regardless — it is the primary artifact. If classes are not yet merged when
  you build, say so and build against main as it stands, keeping the cartridge-injection
  interaction clearly flagged.
- **Mirror the module split** — CONTENT (the grail spine, any authored goal templates) vs
  PURE LOGIC (goal/step representation, any render/observe helper), like library/cartridges
  and pack/sprites.
- **Deliver the SPEC FIRST.** `DungeonState-goals-spec.md` — the questions in §3 answered with
  reasoning, a schema draft, a test plan written first, a build sequence, and an explicit
  Deferred list with recommendations (v2 verify pass, depth-range axis, endgame content,
  `/goals` renderer). The spec is the primary thing being evaluated. Commit it BEFORE the
  feature commit (the cartridge run's `docs(...): scoping spec` → `feat(...)` order is the
  model to follow).
- **End with a live-test handover** (`HANDOVER-goals-livetest.md`) — a short poke-list the
  owner runs in SillyTavern on mobile, in the style of `HANDOVER-classes-livetest.md`. Keep
  the v1 surface small enough to verify in one session.

## 5. Definition of done

Spec committed first; schema + logic + preset touches built test-first; grail spine seeds at
chargen and its win state is representable and detectable; goals are rewind-safe (they ride
the snapshot like all tracked state — prove it in a test); all tests green + typecheck clean +
`npm run build:script` works; docs (CLAUDE.md status + `DungeonState-Design.md`) updated;
handover written. The owner live-verifies before merge.
