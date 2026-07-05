# DungeonState — Chargen screen: design spec

*The third content-phase milestone, LAST in the confirmed order **classes → goals → chargen**,
because it consumes both: it needs classes as structured DATA and it seeds the goals grail-spine.
This is a design spec (decisions + open questions), not a build brief — build after goals lands.*

---

## 1. Motivation

Chargen today is **prose**: preset Steps 1–2 have the model interview the player and emit the
seeding mutations. Three costs:

1. **Variance** — the model improvises stat spreads, starting kit, and framing differently every
   run; nothing is deterministic or balanced.
2. **No teaching** — a new player never sees what STR/DEX/skills/spells *mean*; the systems are
   invisible until they bite.
3. **Tone drift** — the opening is where the indifferent-world register is set, and a prose
   interview is the least controlled place to set it.

Replace it with a **script-owned character-creation screen** (think the *Caves of Qud* / Gold Box
creation flow): the player picks a name, generates stats by a chosen method, picks a class,
casters/faith-bound classes make their first spell/precept choices, with in-screen help text — and
the screen's output **deterministically seeds the dungeon tree** via `writeDungeon`, rather than
being reconstructed from model prose. The preset's prose chargen survives as a **fallback** for the
no-panel path.

This is the same anti-drift move as the map, sheet, and footer: take a thing the model was
improvising and make the SCRIPT own it, from validated state.

## 2. Architecture — a mounted screen, like display/cabinet

Mirror the established mounted-UI split (`src/display.ts`, `src/cabinet.ts`):

- **`renderChargen(state, opts)` (pure)** — takes the in-progress wizard state (name, method,
  rolled/allocated stats, chosen class, chosen spells/precepts, current step) and returns HTML,
  built on the shared `style.ts` `panel()` grammar so it matches the Gold Box look. View state
  (current step, which stat is selected) is **wizard-local**, never dungeon state — chargen runs
  *before* a dungeon exists. Unit-testable with no ST dependency.
- **`bootstrapChargen(store, library, warn)` (guarded ST glue)** — mounts the screen, drives the
  step flow on button/input events, and on FINISH assembles the initial dungeon tree and commits
  it with `writeDungeon` (the namespaced chat-scope writer store.ts already exposes for rewind
  restore). Fail-safe and desktop/mobile-aware like `bootstrapDisplay`.

The screen is **not a persistent panel** — it is a one-time gate. See §6 for the trigger.

## 3. The ClassDef refactor (the load-bearing dependency on classes)

Today a class is a **cartridge**: rules-text in `src/library.ts` keyed by a class-name string
trigger. The wizard needs a class as **structured DATA** — hit die/HP, starting skills, suggested
stat priorities, whether it casts, its starting spell options, whether it is faith-bound (Cleric),
help text. So:

- **Introduce `ClassDef` in `src/library.ts`** (CONTENT, alongside the cartridges): a pure-data
  record per selectable class — `{ id, name, blurb, hpBase, hitAttr, startingSkills[],
  suggestedStats, caster?: {attr, startingSpellChoices[]}, faithBound?: boolean, help }`.
- **One source of truth, two consumers.** The `ClassDef.id`/`name` is the same class string the
  cartridge `trigger.match` already keys on — so the wizard and the cartridge system read the same
  class identity. A class becomes: a `ClassDef` (chargen data) + a `Cartridge` (in-play rules).
  Ship them as a pair; a `ClassLibrary` may co-locate both.
- **Freeform classes still work.** A player who types a custom class ("Battle Mage") in the
  fallback path gets no `ClassDef` and no cartridge — exactly today's behavior. The wizard offers
  only classes with a `ClassDef`.

This refactor is additive: the cartridges are unchanged; `ClassDef` is new data beside them.

## 4. The wizard flow

1. **Name** — freeform; default suggestion offered.
2. **Stats** — choose a METHOD (see §5), then see the six scores with live modifiers and one line
   each of help (what STR/DEX/CON/INT/WIS/CHA do here). Re-roll / re-allocate allowed within the
   method.
3. **Class** — pick from the `ClassDef` roster; the blurb + help text + how the class uses the
   stats just rolled are shown (a caster highlights INT/WIS; a fighter highlights STR/CON).
4. **Spells / faith** — conditional on the chosen `ClassDef`:
   - caster (`caster`): pick starting spell(s) from `startingSpellChoices` (Light pre-highlighted
     as a sound pick, matching the current preset seeding — so the light-economy demo path exists
     without the model railroading it).
   - faith-bound (`faithBound`, Cleric): define the faith's identity (freeform) and pick/enter
     starting precepts — the USER-authored-faith design the cleric cartridge already assumes
     (`factions.faith` + `player.precepts`).
5. **Review & begin** — full sheet preview (reuse `renderSheet` from `src/sheet.ts` — the same
   anti-drift renderer the display panel uses), then FINISH.

Every step carries in-screen help so the systems teach themselves.

## 5. Stat methods

Offer the three the roadmap locked: **3d6 in order**, **roll (4d6-drop-low ×6) then assign**, and
**point-buy** (a budget over a cost curve). Open detail: point-buy budget/cost table.

**Who rolls?** The "script does not roll — `{{roll:NdN}}` lives in the preset" rule governs
*turn adjudication* RNG, whose auditability matters. Chargen is a one-time UI seeding action, not a
narrative adjudication, so the **script rolls here** (a local RNG in `bootstrapChargen`). This does
not weaken the turn-RNG invariant; call it out explicitly in the spec so the boundary is clear.

## 6. Trigger & coexistence with the preset

- **Trigger:** the screen is a start-of-game gate. Candidate mechanisms: detect an empty/absent
  dungeon on a new chat, or a `/newgame` command, or a "New Character" button. Decide during build;
  a command + button is the lowest-risk (explicit, no auto-fire surprises), matching how
  `/display` and `/cabinet` gate their UIs.
- **Fallback stays.** The preset's prose chargen is NOT deleted — it is the path when the panel is
  unavailable or the player declines the wizard. When the wizard runs, it seeds state directly and
  the preset's chargen steps should no-op (the model reads a fully-seeded `[CURRENT STATE]` and
  simply narrates the opening). Decide the handshake: does the wizard also hand the model a first
  "you awaken…" message, or does the model's first turn just read the seeded state? (Leaning: seed
  state + let the model open from it — one less coupling.)
- **Mobile is a hard requirement.** The owner plays on mobile; the wizard MUST work single-column
  on a phone, exactly as the Cabinet's narrow mode and the display panel's tab/dock mode do. Design
  mobile-first, not as an afterthought.
- **Cabinet interaction:** if the Cabinet shell is engaged, chargen should present *inside* it
  (or cleanly before it). Keep them from fighting over `#sheld` — the wizard mounts its own root
  and does not reparent ST chat.

## 7. Seeding (the FINISH action)

`bootstrapChargen` assembles the initial dungeon and commits it once via `writeDungeon`:

- `player.name / class / stats / level:1`, `hp` from `ClassDef.hpBase` + CON, `skills` from
  `startingSkills`, `spells` from picks, `precepts` + `factions.faith:0` for a faith-bound class.
- The **grail-spine goal seeded as a rumor** (per the goals milestone) — this is the concrete
  coupling to goals: chargen is where the macro-goal enters state. The exact shape comes from
  `DungeonState-goals-spec.md`; chargen just writes it.
- Starting room `R01` (lit, per the ambient-light seeding the preset already does) and starting
  inventory.

Because seeding is one `writeDungeon`, it rides the existing snapshot/rewind machinery for free.

## 8. Dependencies & ordering (why chargen is last)

- **Needs classes as `ClassDef` data** — §3. Cannot be built until the class content is settled
  (the `class-cartridges` merge), because the roster and each class's chargen data derive from it.
- **Needs the goals home** — §7 seeds the grail spine, whose schema shape the goals milestone
  defines.
- **Needs `player.spells` / `player.precepts`** — the §13 homes, already shipped.

That triple dependency IS the ordering argument: chargen consumes classes and goals, so it comes
after both. Building it earlier means re-touching it as each dependency lands.

## 9. Open questions (settle at build time)

1. Point-buy budget and cost curve.
2. Wizard→model handshake: seed-only vs seed + authored first message (§6).
3. Trigger mechanism: `/newgame` + button vs empty-dungeon auto-detect (§6).
4. Where `ClassDef` lives relative to the cartridges — same module, paired struct, or a new
   `ClassLibrary` co-locating both (§3).
5. Redo/back within the wizard, and re-running chargen on a fresh chat vs an existing one.
6. How much of the sheet preview reuses `renderSheet` verbatim vs a chargen-specific view.

## 10. Deferred

- Race/background/portrait selection (portraits could later ride the M7 sprite pack).
- Alignment or reputation pre-sets.
- Importing/exporting a character.
- Difficulty / ruleset toggles.

## Definition of done (when built)

Pure `renderChargen` + guarded `bootstrapChargen`, mobile-first, test-first; `ClassDef` data added
additively beside the cartridges with the wizard and cartridge system reading one class identity;
FINISH seeds a valid dungeon (schema-parsing) via `writeDungeon` including the grail-spine goal;
prose chargen preserved as fallback; all tests green + typecheck clean + `build:script` works;
CLAUDE.md + `DungeonState-Design.md` updated; live-verify handover written.
