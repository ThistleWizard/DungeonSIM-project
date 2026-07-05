# DungeonState — Cartridge expansion pack: OPEN BRIEF (for Fable)

*A brief, not a spec. The cartridge SYSTEM is built and live-verified; this task is pure
CONTENT authoring on top of it. Your judgment is being tested on SCOPE and DISCIPLINE, not on
architecture. Deliver a scoping plan first (§4), then author test-first.*

---

## 1. The mission

Author a **cohesive expansion** to the shipped cartridge library — new classes, new regions,
and the first CONDITION-axis content — that broadens what the world can be *without adding a
single line of engine*. Every cartridge you write must earn its place the same way the shipped
five did: **it drives a real, tracked mechanic through EXISTING verbs.** Content that is only
flavor with no mechanical tie-in does not ship.

This is the discipline the original cartridge brief called "don't let content scope balloon,"
inverted: here the point *is* to add content, so the rail that matters is **each addition must
be load-bearing** — prove its engine hook or cut it.

## 2. What exists today (read `src/library.ts` first)

The shipped `DEFAULT_LIBRARY` — study each as a worked example of the discipline before adding:

- **`class.fighter`** — martial identity through existing verbs only: maneuvers ride
  action-resolution; stances + a Second Wind spent-marker are plain `ticks:null` conditions;
  the self-heal is one `_.add('player.hp.cur', n)`.
- **`class.thief`** (alias Rogue) — a `hidden` condition drives stealth; sneak attack consumes
  it; a spotted trap is authored into room contents as a `kind:'trap'` item. Resolved the
  stealth-vs-light tension (a lit source = brutal stealth DC).
- **`class.mage`** — the sharpest tie-in: the Light spell is emitted as a
  `{fuel:20, lit:true}` inventory item, so the **script-owned light economy** gives the spell
  its duration with zero new code. Attack spells resolve through the combat engine's
  degree-band damage (NOT dice — see the hard rule in §3).
- **`class.cleric`** (alias Priest) — no pantheon; FAVOR is the god-as-faction at
  `factions.faith` (the ±5 applier clamp + standing renderer come free); favor shifts divine
  casting DCs; precepts render via `showPrecepts`; Divine Light rides the conjured-light
  economy.
- **`region.dwarven_mines`** — two factions carried entirely by the tracked `factions`
  standing home; a self-perpetuating room-stamp rule (`region:'dwarven_mines'`); §16
  situation-not-quest framing.

**The engine hooks available to ride (this is your palette — no new ones):**

- `player.conditions[]` — `ticks:null` (persistent until explicitly removed) or `ticks:n`.
  NOTE: condition auto-expiry is a *queued but unbuilt* engine task — a `ticks:n` condition
  does NOT count down yet. Author to that reality (persistent conditions + explicit removal),
  and you may note where auto-expiry would improve a cartridge.
- The **script-owned light economy** — any `{fuel, lit}` item burns down automatically.
- The **`factions` standing home** — `_.add('factions.<id>', ±1)`, applier-clamped ±5, with a
  free threshold-label renderer (hostile/wary/neutral/tolerated/trusted).
- The **action-resolution + combat engines** — checks vs DC, and degree-band damage.
- `player.spells[]` (`showSpells`), `player.precepts[]` (`showPrecepts`).
- Script-owned **corpses + lazy loot-on-search**; `rooms.*.contents` as real containers;
  `rooms.*.ambient_light` (a room's own light source); `rooms.*.region` / `rooms.*.depth`.
- The `_.move` verb (relocate an object between containers with state intact).

## 3. Hard rules (non-negotiable)

- **Every cartridge drives a tracked mechanic through an EXISTING verb.** In your plan, name
  the specific hook each cartridge rides (§4). No hook, no ship.
- **Combat/damage rules quote the engine's degree-band language, NEVER dice.** Writing "1d6"
  or "roll damage dice" in a cartridge re-creates a real, fixed adjudication bug — the model
  dithers because the combat engine speaks in success-degree bands + weapon class, not dice.
  Match `class.mage`'s attack-spell wording exactly (circle → weapon class → degree band).
- **§16 tone, verbatim discipline.** Every cartridge frames its content as AFFORDANCES the
  player may pull on or ignore — never pending objectives. The dungeon is indifferent. Every
  shipped cartridge ends on a TONE line; match that register. Regions are SITUATIONS, not
  quests; classes are toolkits, not motives.
- **Pure data, no functions.** Cartridges are `Cartridge` records (`src/library.ts`). If a
  cartridge needs a live value rendered, it uses the existing declarative flags
  (`factions`, `showSpells`, `showPrecepts`) — you may add ONE new flag to the pure renderer
  (`src/cartridges.ts`, tested) if genuinely needed, and must justify it. Prefer not to.
- **Additive + defaulted; test-first.** No existing test breaks; typecheck clean. New content
  gets anchor/selection tests in `tests/cartridges.test.ts` in the existing style (each new
  cartridge: activates on its trigger, dormant otherwise, rules-text anchors present).
- **Branch off `main`, ISOLATED.** This is its own branch so bug-attribution stays clean —
  the owner live-verifies it as a unit. Do NOT fold it into other in-flight work.
- **Region ids that appear in the preset's region index** must be added to
  `tools/build-phase2-preset.py` and the preset regenerated
  (`python tools/build-phase2-preset.py`) — same seam `dwarven_mines` uses. Classes selectable
  at chargen must be offered by the chargen prompt. If you add a class the preset doesn't
  offer, say so (it's then only reachable via a freeform-class save) and decide whether to
  wire it.

## 4. Your judgment call — scope it, then justify it

**You decide WHICH cartridges and HOW MANY.** This is the evaluated part. A tight, coherent,
every-one-load-bearing bundle beats a sprawling one. A suggested (not mandatory) shape:

- **2–4 new classes** from the classic spread (Ranger, Paladin, Bard, Barbarian, Druid,
  Warlock, Monk). Pick ones whose fantasy maps cleanly to existing hooks — e.g. a Ranger's
  tracking/quarry as a condition, a Paladin's oath as precepts + a `factions.faith`-style
  favor, a Bard's inspiration as a grantable condition. Skip any whose identity would demand
  new engine (if a class only works with a resource no system tracks, either express it
  through an existing hook or cut it).
- **1–2 new regions**, each a coherent stratum with its own factions, `ambient_light`
  guidance, self-stamping rule, and §16 situation framing — `dwarven_mines` is the template.
- **The first CONDITION-axis content** — the condition trigger axis ships with ZERO content
  today (it exists, proven by tests only). Author a small set of condition cartridges
  (poisoned, cursed, blessed, diseased, frightened…) — rules-text on how to adjudicate WHILE
  the condition is live. This is the cheapest, highest-value gap to fill and it exercises the
  third axis for real for the first time.

**Deliverable order:**

1. **A scoping plan FIRST** (a short `DungeonState-expansion-spec.md`): the exact roster you
   chose, and for EACH cartridge one line naming the tracked mechanic + existing verb it rides
   and the §16 framing angle. Cut anything you can't defend. Note anything deferred and why.
   Commit this before the content commit (`docs → feat`, the cartridge-run order).
2. **Then author** — content in `src/library.ts`, tests in `tests/cartridges.test.ts`, preset
   touches where a region index or chargen class list needs it (regenerate the preset).
3. **A live-test handover** (`HANDOVER-expansion-livetest.md`) — a poke-list per new cartridge
   in the style of `HANDOVER-classes-livetest.md`. **Keep the whole bundle verifiable in ONE
   mobile session** — the owner's live-verify bandwidth, not your output, is the real
   constraint; a coherent small bundle that gets verified beats a big one that backs up.

## 5. Definition of done

Scoping plan committed first; every cartridge names a real engine hook; content authored pure +
test-first with selection/anchor tests; combat wording quotes degree bands not dice; §16 tone
holds throughout; preset regenerated if a region index / chargen class changed; all tests green
+ typecheck clean + `npm run build:script` works; CLAUDE.md content-status note + handover
written. The owner live-verifies before merge.
