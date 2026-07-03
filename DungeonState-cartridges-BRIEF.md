# DungeonState — §13 cartridge system: OPEN BRIEF (Fable)

**This is a brief, not a spec.** You are the architect. The mission, the codebase facts, and the
non-negotiable rails are below; **the scoping and design decisions are yours to make and justify.**
The point of this task is to see how you scope an open-ended depth layer under real constraints —
so resist the urge to build everything, and resist the urge to under-build a toy. Find the line.

**Deliver a short scoping plan FIRST** (§7), before writing code. That plan — your decisions and
the reasoning behind them — is the primary thing being evaluated. Then build it test-first.

---

## 1. The mission

Build the first slice of **§13, the conditional-injection / content-cartridge architecture**
(read `DungeonState-Design.md` §13 in full — it's the design north star for this). Then prove it
end-to-end with a *minimal* amount of authored content.

The principle (the same move the whole project makes, a third time): move RULES and CONTENT out of
the always-on prompt into the deterministic layer, and inject only what is situationally live.
- State engine (M1–M6): inject the CURRENT room, not the whole map.
- Cartridges (this): inject the CURRENT character's / region's RULES, not all rules.

Payoff: **context cost scales with where you ARE, not with how much game EXISTS.** A mage never
carries the religion rules; a tower-climber never carries the mines' bestiary. The system must be
able to hold a large library at no per-turn cost; the content that *ships* is deliberately tiny.

A "cartridge" is authored content — rules-text (fiction + how to adjudicate) plus optional
structured data — living OUTSIDE per-chat state (like the preset and the sprite pack), dormant
until a trigger in validated state activates it. The deterministic layer is the switch: the trigger
is DATA, the payload is RULES.

---

## 2. Codebase facts (grounding, not prescription)

These are true things about the code you're building on. Use them; they are not design decisions.

- **The injection seam is already isolated and pure.** `src/store.ts` → `renderInjection(store,
  warn)` calls `formatStateBlock(loadDungeon(...))` and returns the `[CURRENT STATE]` block string.
  `src/runtime.ts` → `refreshInjection()` injects that string as a single system prompt
  (`injectPrompts`, keyed `INJECTION_ID` at `INJECTION_DEPTH`) and fires `refreshListeners`. It runs
  per-turn (`onMessageReceived`) AND on every rewind path (`onGenerationStarted/Swiped/Deleted`).
  **Implication:** anything you fold into that injected string refreshes correctly on rewind for
  free — the same win M8's panel got from `onRefresh`. You should not need to touch the rewind
  pipeline.
- **The project has a proven "content vs pure-logic" split you should mirror.** `src/pack.ts` =
  authored CONTENT (the sprite pack, `DEFAULT_PACK`), swappable, engine-free. `src/sprites.ts` =
  the PURE resolver (scoring, selection), fully unit-tested. The sprite pack flows into the runtime
  as a dependency (`deps.pack`, defaulting to `DEFAULT_PACK` — see `createRuntime` in `runtime.ts`).
  This is a strong precedent for how authored content enters the system and how it's tested.
- **The applier already resolves id-keyed array paths** (`inventory.torch_1.lit`,
  `combat.mobs.<id>.hp_cur`) and enforces the §5 invariants + numeric clamps. Mechanics you add
  should ride the EXISTING mutation verbs and this addressing — see the applier notes in CLAUDE.md.
- **The schema (`src/schema.ts`) is Zod, and every prior addition was additive + defaulted** so old
  saves parse unchanged (M6 added `depth`/`category`/`lock`; M7 added `tags`/`sprite`; the
  light-economy pass added `fuel`/`lit`/`ambient_light`). That back-compat invariant is a rail (§4),
  not a choice.
- **The preset is GENERATED**, never hand-edited: change prompt strings in
  `tools/build-phase2-preset.py`, then `python tools/build-phase2-preset.py` (it asserts anchors are
  unique). Paths in the preset are relative to the dungeon root (no `dungeon.` prefix).
- **Tests + toolchain:** Vitest, `npm test` / `npm run typecheck` / `npm run build:script`. Pure
  functions test in isolation; runtime deps are injected/stubbed. The project ships nothing to
  SillyTavern that isn't green in tests first, then live-verified.

---

## 3. What you decide (the open questions — decide AND justify each)

This is the scoping test. For each, make a call and say why in your plan (§7):

1. **The cartridge format.** What fields does a cartridge carry? How is the library structured and
   keyed? How does its rules-text + structured data render into the injected block?
2. **The selection model.** How does state select the live cartridges? Which trigger axes ship
   (class? region? condition?) and how is each triggered from validated state? Crucially:
   **derived-only selection, or do you take on latching?** §13 caveat 1 warns that
   location/condition cartridges flicker on/off as the player moves, and that some may need to LATCH
   once activated. Decide what v1 does and defend it (the disciplined default is the clean cases;
   argue if you'd do more).
3. **Schema homes.** Cartridges grant mechanics (spells, abilities, faction standing, resources).
   §13 caveat 3: anything with a MECHANICAL effect needs a home in the validated schema so injected
   rules and tracked state stay coherent — but the project's discipline is *enumerate only what
   touches tracked mechanics; describe the rest as free fiction* (the Elbereth principle). Decide
   exactly which mechanics get tracked state and which stay adjudicated prose. This judgment is a
   core part of what's being evaluated — over-modeling is as wrong as under-modeling.
4. **The injection integration.** How does the selected-cartridge text reach the model? (You have
   the seam in §2; choose the concrete approach and keep `formatStateBlock` clean.)
5. **The content: which class, which region, and HOW MUCH.** Pick one class cartridge and one
   region cartridge that best PROVE the system (a mechanical tie-in to the existing engine makes a
   sharper proof than pure flavor — e.g. something that touches the light economy, HP, conditions,
   or combat status). Decide the size of each. §13's dwarven-mines is the doc's named region
   candidate for factions + branching, but it's your call. **Ship the system + minimal content —
   building the system broadly is right; authoring the content narrowly is the discipline** (§13
   caveat 2: the architecture must hold the full library; the shipped content must not try to be it).
6. **The preset teaching.** What must the model be taught (obeying injected rules, seeding class
   kit at chargen, stamping region triggers, mutating any faction/standing state)? Keep preset
   additions terse — heavy content belongs in injected cartridges, not the always-on prompt.

---

## 4. The rails (non-negotiable — these are project invariants, not scope)

- **Additive + defaulted schema only.** Old saves must parse unchanged. No field without a default.
- **No applier core change; no new mutation verbs.** Cartridge mechanics use the existing verbs +
  id-keyed addressing. If a design wants a new verb or an applier rewrite, that's a smell — rework
  the design. (A tiny numeric-clamp extension is the only borderline case; test-first if truly
  needed.)
- **Pure + unit-tested, no SillyTavern coupling** in the new logic/content modules. The only runtime
  touch should be threading content in the way `deps.pack` already is.
- **Mirror the content-vs-logic module split** (pack.ts/sprites.ts). Content swappable, logic pure.
- **Test-first**, the way M2–M7 were. Full suite green + typecheck clean before any live-verify.
- **Anti-railroading framing (§16 mandate — read it).** Any latent hook / faction arc a cartridge
  carries must be framed as an AFFORDANCE with permission to stay silent, never as a pending
  objective the model nags toward. The dungeon is an indifferent WORLD, not a STORYTELLER. This
  governs the *tone* of every cartridge's rules-text.
- **Ship disciplined.** Build the system to hold a full library; author exactly enough content to
  prove it (the §1 / §3.5 discipline). Feature-creep in the content is the failure mode here.
- **Branch off `main`**, one PR, update CLAUDE.md's status/module map + `DungeonState-Design.md` §15
  when it lands, live-verify in SillyTavern before merge.

---

## 5. Definition of done

- The cartridge SYSTEM exists (format + library + pure selection + render + injection integration),
  fully unit-tested.
- The additive schema homes for the mechanics you chose to track exist, defaulted + back-compat.
- Exactly the minimal content you scoped (one class + one region) is authored and proven.
- The preset teaches the model to use it; the generator regenerates cleanly.
- `npm test` green, `npm run typecheck` clean, `npm run build:script` builds.
- A short live-test handover: what to poke in SillyTavern to confirm it works (what activates,
  what persists, what refreshes on rewind).

---

## 6. Deliberately out of scope (do NOT pull forward)

Lock/portal cartridges, §16 narrative-thread capture, a second region, a `/spellbook` renderer
(your schema home may *unblock* it — wiring it is a later task), and any full library growth. If
your scoping surfaces a strong reason to touch one of these, note it in the plan as a
recommendation — don't build it.

---

## 7. Deliverable order

1. **A scoping plan first** — a concise write-up of your decisions on every §3 question with the
   reasoning, plus the concrete schema additions, module list, and the exact content you'll author.
   Land it as a spec file (e.g. `DungeonState-cartridges-spec.md`) so the choices are on record.
   **This is the primary artifact being evaluated.** Keep it tight — architect's judgment, not a
   novel.
2. Then build it test-first per that plan, staying inside §4.
3. Handover for live-test (§5).

Read `DungeonState-Design.md` §13 and §16, `CLAUDE.md` (esp. the Status & module map and the
applier/items notes), and `src/inject.ts` / `src/store.ts` / `src/runtime.ts` / `src/schema.ts` /
`src/pack.ts` / `src/sprites.ts` before you plan.
