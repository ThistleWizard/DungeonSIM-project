# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this project is

**DungeonState** — Phase 2 of an LLM-powered open-ended dungeon crawl that runs inside
SillyTavern. The project is currently in the **design/handoff stage**: there is no
application source code yet, only design artifacts and a vendored reference library.
The job is to build the script described in `DungeonState-Design.md`.

The founding principle (drives every decision below): **the LLM narrates and adjudicates;
it does not remember.** Phase 1 held all game state in re-emitted prose (a full
`<dungeon_state>` ledger every turn) and drifts on long runs. Phase 2 moves state into
real, persisted, Zod-validated variables, with the model emitting only small *mutations*.

## Repository layout

The actual project files live at the repo root:

- `DungeonState-Design.md` — **the spec.** Read this first. Architecture, schema design,
  invariants, and the M1–M7 build milestones. Section references (§5, §10, etc.) below
  point into it.
- `dungeon-schema.zod.ts` — first-draft Zod schema for the chat-scope state tree (M1).
- `extract-commands.spec.md` — behavioural contract + test cases for the command parser
  (M2). Build the parser test-first against these (R1–R11).
- `DungeonSIM.json` — the working Phase-1 SillyTavern preset (v0.1.2). OpenAI-style
  preset JSON; reference for the existing game's prompt logic, not code to edit casually.
- `JS-Slash-Runner-main/` — **vendored reference copy of Tavern Helper** (the runtime this
  script targets). See below.

## Architecture (the big picture)

The system has three layers; the script you build is the middle one:

1. **SillyTavern preset** (`DungeonSIM.json`, evolved): narration, adjudication, and the
   command grammar. Emits prose + an `<UpdateDungeon>` mutation block each turn.
2. **DungeonState script** (Tavern Helper script scope) — the thing being built:
   - On `GENERATION_ENDED` / `MESSAGE_RECEIVED`: `extractCommands(text)` → validate against
     schema + old-value check → `updateVariablesWith(applier, {type:'chat'})` → snapshot to
     `message` scope for rewind safety → build `delta_log`.
   - On `GENERATION_STARTED` (prompt assembly): inject a **compact** authoritative state
     block (current room + exits + sheet + inventory + active combat), **not** the whole tree.
3. **Tavern Helper variable store** — the canonical persisted dungeon state.

**Division of labour:** the model decides *what happens* and *which* mutations to emit; the
script *computes and enforces* — arithmetic (HP −= dmg), threshold checks, and the
invariants below. `{{roll:NdN}}` RNG stays in the preset; the script does not roll.

### State storage model

State is stored in Tavern Helper **chat-scope** variables, namespaced under a single
`dungeon` key (e.g. `dungeon.player.hp.cur`) to avoid colliding with other extensions.
Mutation-command paths are relative to `dungeon.` and the applier prepends it. The room map
is a graph stored directly as nested objects (`dungeon.rooms.R03.exits.north = {...}`).

### Invariants the applier MUST enforce (§5 — the whole point of Phase 2)

1. **Topology lock** on `rooms.*.exits.*`: may add an exit to a new direction or change its
   `state`; may never delete an exit or redirect `to` (except a secret-reveal flag or an
   explicit destruction command). An exit's `to` is **write-once**: `null` (an unexplored way
   out — `ExitSchema.to` is `string | null`, default `null`) → a room id on **discovery** is
   allowed and auto-writes the reciprocal; id → a *different* id is a blocked redirect.
   Reciprocal edges auto-maintained.
2. **Inventory legality**: remove/decrement only if present in sufficient qty; equip only if owned.
3. **Numeric bounds**: clamp `hp.cur` to `[0, hp.max]`; the script rolls skill marks into
   rank-ups (compute, don't trust the model).
4. **Old-value confirmation**: a `set`'s declared old value is compared to stored; mismatch
   is logged as desync (apply new value but flag it — visible, never silent).
5. **Append-only** rooms/bestiary except whitelisted mutable subfields.

On any failed invariant or illegal path: do not apply, push `[BLOCKED] …` to `delta_log` and
`console.warn`. Never corrupt the tree, never throw out of the parser.

## Critical constraints

- **Do NOT install or depend on MVU / MagVarUpdate** (`MagicalAstrogy/MagVarUpdate`). Its
  shipped code contains base64-obfuscated jailbreak prompts (`src/prompts/*.txt`, wired in
  via `src/function/update/invoke_extra_model.ts`). We **reimplement** its good design ideas
  (mutation syntax, paren-counting extractor, dual stat/display data) on top of Tavern
  Helper directly. Mining MVU's parser design for reference is fine; importing/running it is not.
- **Build on Tavern Helper's variable API — don't write a persistence/path/merge layer.**
  Use the primitives in `JS-Slash-Runner-main/.../src/function/variables.ts`:
  `getVariables`, `replaceVariables`, `updateVariablesWith` (main entry point),
  `insertOrAssignVariables`, `insertVariables`, `deleteVariable`, `registerVariableSchema`.
- The **command parser is a pure function** (no SillyTavern dependency) — build and unit-test
  it in isolation per `extract-commands.spec.md`. The paren-counting state machine (so inner
  `);` inside string args don't terminate a call) is the one genuinely fiddly bit; get R3 right.

## Tooling

The DungeonState project (repo root) is a TypeScript project with Vitest + Prettier:

```bash
npm install
npm test                     # vitest run (all tests in tests/)
npm run test:watch           # vitest watch
npx vitest run -t "R3"       # run a single test by name substring
npm run typecheck            # tsc --noEmit
npm run build                # tsc → dist/ (typecheck/compile only)
npm run build:extension      # esbuild → dist/index.js (the native ST extension — PRIMARY)
npm run build:script         # esbuild → dist/dungeonstate.js (legacy Tavern Helper bundle)
npm run format               # prettier --write
```

`build:extension` (via `tools/build-extension.mjs`) produces the primary deliverable:
`dist/index.js`, the native ST-extension bundle (lodash/zod/yaml/json5 bundled, and
COMMITTED to git — ST installs extensions by cloning the repo; `manifest.json` at the
root points at it; release flow in `RELEASING.md`). `build:script` is the legacy Tavern
Helper bundle (TH iframe globals, not bundled; install flow in `LOADING.md`) — it
retires once the extension port live-verifies. `build` is just `tsc`.

`src/parser.ts` is a **pure function** with no SillyTavern dependency — it and the schema
run fully under Vitest. The applier, event wiring, and prompt injection (M3+) will need ST
globals (`getVariables`, `updateVariablesWith`, etc.); stub or inject those for unit tests
rather than importing the runtime.

Value parsing in the parser layers JSON → number → **JSON5** → YAML → raw string. JSON5 is
what makes R4 work: plain YAML silently mis-parses compact object literals like `{id:'x'}`
(it reads the whole thing as a key). Keep JSON5 ahead of YAML.

`JS-Slash-Runner-main/JS-Slash-Runner-main/` is the vendored reference copy of Tavern Helper
(gitignored, reference only — not built or tested here). Its own toolchain uses pnpm
(`pnpm install && pnpm build`).

### Where to look in the reference library

- `src/function/variables.ts` — the API we build on (read `updateVariablesWith`,
  `registerVariableSchema`, the `VariableOption` union, and the swipe-id-indexed `message`
  scope used for rewind/branching).
- `src/function/index.ts` — confirms what's exported to scripts.
- Tavern Helper exposes `z` (Zod) and lodash `_` as globals via auto-imports; the schema file
  relies on this. When unit-testing outside ST, `import { z } from 'zod'` instead.

## Build order

Follow the milestones in `DungeonState-Design.md` §8: **M1** schema + chargen seeding →
**M2** parser (`extractCommands`) → **M3** applier + invariants (this is the milestone that
kills drift) → **M4** preset surgery (full-ledger → `<UpdateDungeon>` mutations) →
**M5** rewind safety (message-scope snapshots) → **M6** SVG map render → **M7** sprite
seed-locking. Prove linear-play state persistence (through M3) before rewind, combat math, or
the TTRPG depth layer (§13).

### Status & module map

- **M1 done** — `src/schema.ts` (`DungeonSchema`, `emptyDungeon`, `ROOT_KEY`).
- **M2 done** — `src/parser.ts` (`extractCommands`), `src/types.ts` (`Command`).
- **M3 done** — `src/applier.ts` (`applyCommands`, pure) + `src/store.ts`
  (`processMessage`, `makeStore`, behind an injectable `VariableStore`).
  - **Skill rank-up rollover** (the second half of §5 invariant 3, found unbuilt during M7
    live-testing and added on branch `skill-rankup`): `applySkillRanks`, a post-apply pass
    (runs alongside the light economy) that rolls accumulated `marks` into `rank` — the model
    only ever increments `marks`, the SCRIPT decides the rank-up. Each rank costs `3 + 2*rank`
    marks; excess rolls OVER (a big single-turn gain chains multiple rank-ups); caps at rank 5
    (marks clamped to 13/13); `marks_needed` is always recomputed from rank (self-heals stale
    saves). Before this, marks sat full forever and the sheet's rank dots never advanced.
- **M4 done** — `src/inject.ts` (`formatStateBlock`, the thinned §6 block) +
  `renderInjection` in store.ts. Preset forked to `DungeonSIM-Phase2.json` (v0.2.0) via
  `tools/build-phase2-preset.py` (non-destructive; Phase 1 `DungeonSIM.json` untouched):
  the ledger prompt became `<mutation_protocol>` (`<UpdateDungeon>` grammar), the CoT
  reads `[CURRENT STATE]` and emits mutations, chargen seeds via `_.assign`/`_.insert`.
- **M4.5 done (runtime bridge)** — `src/runtime.ts` (`createRuntime`, injected deps; a
  self-guarding `bootstrap()` reads Tavern Helper globals) + `tools/build-script.mjs`
  (esbuild → single `dist/dungeonstate.js`; lodash/zod/yaml resolve to TH globals, json5
  bundled) + `LOADING.md`. Injection is **depth injection** of the `[CURRENT STATE]` block
  via `injectPrompts`/`setExtensionPrompt` — **not** a `{{dungeon_state}}` macro (the preset
  has no such token; it reads the injected block).
- **M5 done (rewind safety, §7)** — `src/rewind.ts` (`Timeline` interface + pure
  `baselineBefore`) + rewired `src/runtime.ts`. The apply path moved from the iframe
  `GENERATION_ENDED(text)` event to `MESSAGE_RECEIVED(id, type)`: apply → snapshot the
  post-turn dungeon into the message's swipe-indexed message scope → refresh injection.
  `GENERATION_STARTED('swipe'|'regenerate')` rolls chat scope back to the pre-turn baseline
  (preceding message's snapshot) so re-rolls don't double-apply; `MESSAGE_SWIPED` restores a
  navigated-to swipe; `MESSAGE_DELETED` restores the tail. `src/store.ts` gained
  `readDungeon`/`writeDungeon` (namespaced chat-scope restore). Unit-tested incl. the
  no-double-apply regenerate case, and **verified live in SillyTavern**: swipe-forward,
  swipe-back, and delete all restore correct HP — confirming `GENERATION_STARTED` reports the
  generation type on the target build, so the baseline rollback fires. A follow-up fix
  (`37e1a2e`) rolls the baseline back PAST a snapshotless user message on delete, so deleting
  an AI turn whose predecessor is the player's command no longer leaves that turn's mutations
  in chat scope; re-running the command sees the pre-turn state. **Re-verified live** (M7
  session): delete-then-rerun rolls back room/HP/contents cleanly. The M7-session engine work
  (script-owned corpses + lazy loot on search, ambient room light, stack-quantity
  conservation) is also **live-verified**.
- **M1–M5 verified live.** State persists, the §5 invariants hold, drift is gone, and rewind
  is safe in the real app. The every-turn MUD status footer (`Light:`/`Exits:`/`Here:`;
  contents concealed in darkness) is now **script-owned** (`src/footer.ts`, the "option B"
  move): `renderFooter` builds it from the POST-apply dungeon and `embedFooter` splices it
  (sentinel-wrapped, idempotent) into the AI message just before the `<UpdateDungeon>` block,
  via an injected `setMessageText` dep in `runtime.ts` (`setChatMessages` in bootstrap). This
  fixed a real playtest bug: with the model owning the footer, that terminal-looking MUD block
  sat right before the mutation block, and on heavy combat turns the model wrote it, felt
  "done", and dropped `<UpdateDungeon>` entirely (state silently froze). Now the mutation block
  is the model's natural LAST output, and the footer can't disagree with the variables (it's
  rendered from applied state, not hand-computed from the pre-turn `[CURRENT STATE]`). The
  preset's TASK 10 was updated to match (footer instruction removed; `<UpdateDungeon>` marked
  the non-optional final emission, with a malformed-turn guard).
- **M6 done (automap)** — `src/map.ts` (`renderMap`, pure:
  grid-walk layout from the `rooms` graph → 8-bit SVG of the current depth; deterministic +
  stable coordinates, current-room amber highlight, undiscovered-exit `?` stubs,
  vertical/portal markers, `data-room-id`/`<title>` hooks for M8) + exported `computeLayout`
  (the layout seam, used by tests). Honours the three-layer knowledge model (§spec B6): the
  map draws only what the player can perceive (cartographer model): secret (`state:'hidden'`)
  exits and unrevealed locks never appear, and a link's WIRING (`category`) + destination stay
  hidden until traversed — visible fiction is shown (stairs read as `↓`/`↑`), but a trapdoor
  disguised as an archway renders as a plain unexplored stub until used. `src/commands.ts`
  (`registerMapCommand`, injectable;
  `bootstrapMapCommand` reads `SillyTavern.getContext()` for `SlashCommandParser` + popup) wires
  `/map`, registered from runtime's bootstrap against the shared chat-scope store. Schema gained
  additive, defaulted forward-compat fields (M1–M5 safe): exit `category`
  (`spatial`/`vertical`/`portal` — interior wiring, independent of fiction `type`), `lock` +
  `lock_revealed` (discoverable locks), and room `depth`. These make portals/branches/locks
  *representable*; their gameplay stays deferred (§13/§15). **Verified live in SillyTavern:**
  `/map` registers and renders an accurate current-depth automap in the running app.
- **M8 prep done (sheet/inventory renderers)** — `src/sheet.ts` (`renderSheet`, `renderInventory`,
  pure): full structured Gold Box character sheet + inventory as styled HTML, straight from
  `player.*` / `inventory[]` (same anti-drift move as the map). `src/commands.ts` generalised to
  `registerView` + `registerAllCommands`; `bootstrapMapCommand` → `bootstrapCommands` registers
  `/map`, `/character`, `/inventory`. Pulled forward so M8 is layout/CSS over proven renderers.
  `/spellbook` deferred (no spells field in the schema until the §13 class-cartridge layer).
  **Verified live in SillyTavern:** all three commands register and render correctly.
- **M8 done (Gold Box display panel, §14) — built, unit-tested, and live-verified in SillyTavern**
  (button + `/display`, per-turn updates, swipe/delete consistency, narrow→tabs all confirmed).
  Follow-up **graphical/appearance pass — DONE (`restyle` branch off `m8-display`)**: `src/style.ts`
  reskinned to an SSI Gold Box palette (navy-black + parchment/gold, beveled double-frame `panel()`
  with a recessed uppercase title bar, optional pixel webfont via the `FONT` const → monospace
  fallback); `renderViewport` (display.ts) became a framed **scene window** — room-typed background +
  a positioned `data-sprite-slot` that M7 fills (the `data-viewport` hook moved onto the scene div),
  lighting-aware (dark ⇒ void + "you stand in darkness"); `map.ts` SVG colors synced to the new
  palette. Pure/additive (new `frameLt`/`frameDk`/`stone`/`green` tokens; signatures unchanged), 125
  tests pass, no engine touch. NOT yet live-verified in ST. The pixel font needs an ST-side
  `@font-face`/custom-CSS load for the full DOS-CRPG look (graceful monospace until then).
  `src/display.ts`: pure `renderDisplay` (a 2×2 dashboard of Viewport · Map · Character ·
  Inventory tiles, each reusing the existing renderers) + `renderViewport` (a live text
  stand-in — current room, or faced mob in combat — carrying a `data-viewport` hook M7 fills
  with the sprite). Container-responsive: wide panel → 2×2 quadrants; narrow dock/phone →
  single column + tab bar. `bootstrapDisplay` (guarded) mounts a fixed right-rail into the
  parent ST DOM via `$(sel, parent.document)`, registers a **"Display" input-bar widget**
  (TH `replaceScriptButtons` + `eventOnButton`) + a `/display` toggle, persists on/off in
  localStorage, default OFF (§14 hard requirement; reflows `#sheld` only when on). Lives every
  turn AND every rewind: `createRuntime` gained an `onRefresh` listener registry fired inside
  `refreshInjection`, and `bootstrap()` registers the panel's `refresh` there — so the panel
  can never disagree with the chat (the §14 M5 dependency, free). Shared `src/style.ts`
  (palette + `panel()` card) keeps all tiles identical; `sheet.ts` refactored onto it.
- **M7 done (sprite system, LIBRARY-first) — built, unit-tested, partially live-verified.**
  Fills the scene window's `data-sprite-slot` hook (added by the restyle). Ladder: **curated
  tagged sprite pack (primary) → image-gen fallback (deferred) → text/placeholder**. `src/pack.ts`
  — the pack FORMAT (`SpriteEntry`/`SpritePack`) + the controlled vocab the model emits
  (`ARCHETYPES`/`SUBTYPES`/`SIZES`/`DESCRIPTORS`) + a self-contained `DEFAULT_PACK` of inline-SVG
  silhouettes (two tints per archetype + descriptor variants, so per-instance variety is
  observable). Pack is CONTENT, not engine — swap the module to ship a different pack (`src`s can be
  data-URI or URL). `src/sprites.ts` — the PURE resolver: `scoreSprite` — THREE weighted tiers,
  archetype ×10 ≫ **subtype/species ×5** ≫ descriptor ×1 (size scores as a descriptor; unknown tags
  contribute 0). The species tier (added post-M7) fixes "goblin emits humanoid+fanged → resolves to
  an orc": an exact species match out-scores any realistic descriptor collision without crossing
  body plans, and an unlisted species degrades gracefully to archetype matching (so the preset's
  species list and the pack need not be in lockstep). `resolveMobSprite` (top-scorers tie-broken by
  `hashId(mob.id)` FNV-1a → `pack:<id>`
  ref, else category-generic, else null), `resolveSprites` (idempotent, deep-clones, locks a `sprite`
  onto each unresolved mob), `spriteRefToSrc` (ref→`src`; `gen:` deferred→null), and the
  self-guarding DOM filler `fillSprites` (turns a slot's `data-sprite-ref` into an `<img>`; no-ops
  without a DOM, so importing under Vitest is harmless). **Schema:** additive/defaulted
  `bestiary.<type>.tags` (selection at the TYPE level) + `combat.mobs[].sprite` (the locked ref,
  per INSTANCE) — pre-M7 saves read back `[]`/`null`. **Runtime:** `createRuntime` takes a `pack`
  (default `DEFAULT_PACK`); in the `MESSAGE_RECEIVED` apply path, `resolveSprites` runs *before*
  snapshot/footer/injection and persists via `writeDungeon`, so the lock is rewind-stable and all
  reads see the same state. **Display:** the viewport emits the locked ref into `data-sprite-ref`
  (read straight from the faced mob; empty in darkness / nothing faced); `bootstrapDisplay` takes
  the pack and calls `fillSprites` after every render → rides every refresh/rewind. **Preset:**
  bestiary rule 5 now teaches the model to emit `tags:[<descriptors>]` (archetype first) from the
  full vocabulary with examples. Pack-agnostic + cache-once gen fallback stay as designed (§15).
  **Live-verified in ST:** silhouettes render per faced mob, same-type mobs get distinct
  silhouettes (hash variety) that stay stable turn-to-turn, descriptors shift the art, the
  lock holds across swipes, and darkness / nothing-faced shows an empty viewport. M7 PASSED.
- **§13 cartridge system v1 (branch `cartridges`, spec'd in `DungeonState-cartridges-spec.md`) —
  built test-first, and LIVE-VERIFIED in SillyTavern (2026-07-02), merged to `main`.** All six
  live tests passed: class cartridge activates at chargen (Mage seeds `player.spells`, `[CLASS
  RULES]` injects; Fighter control clean); the Light spell rides the script-owned light economy
  end-to-end (conjured light ticks 20→0 with zero model bookkeeping, room goes dark, recast bumps
  to `_2`); the region cartridge loads on entry, SELF-PERPETUATES (the model stamps new rooms
  `region:'dwarven_mines'` unprompted), and unloads/reloads on the room round-trip; faction
  standing changes by a single point on a witnessed act (a fleeing goblin reported the attack →
  one `_.add('factions.gravemaw_goblins', -1)`, no per-turn drift), renders `-1 (wary)`, and
  survives leaving/re-entering the region; rewind is consistent (delete the standing-add turn →
  back to 0, rerun → −1, sections re-render from the rewound tree); and the §16 tone held all
  session (indifferent world, no quest-nagging, no cast-steering). One deferred v1.1 CONTENT
  follow-up (not engine): the `class.mage` cartridge doesn't pick a lane for offensive spells in
  combat, so the model dithers/fudges on Magic Missile — a one-line fix in `CLASS_MAGE.rules`.
  Conditional injection: authored RULES live outside
  the per-chat state and inject only when a trigger in validated state is live (context cost
  scales with where you ARE, not how much game EXISTS). Mirrors the pack/sprites split:
  `src/library.ts` = CONTENT (data-only `Cartridge` format — trigger + rules-text + declarative
  dynamic sections — plus `DEFAULT_LIBRARY`: `class.mage`, whose Light spell rides the light
  economy as an inserted `fuel`+`lit` item, and `region.dwarven_mines`, factions + standing);
  `src/cartridges.ts` = PURE logic (`selectCartridges`/`renderCartridges`, derived-only
  selection over three axes — class = `player.class`, region = the current room's new `region`
  stamp, condition = active condition name; no latching, so rewind-correctness is free).
  Schema homes (additive + defaulted): `player.spells`, root `factions` record (applier-clamped
  ±5 in `clampForPath` — the one sanctioned applier touch), `rooms.*.region` (immutable, set at
  room creation like `ambient_light`). `renderInjection` appends live `[CLASS/REGION/CONDITION
  RULES — …]` sections after the `[CURRENT STATE]` block (one string, one refresh path);
  `createRuntime` threads `deps.library` like `deps.pack`. Preset: obey-injected-rules line
  (protocol preamble + TASK 2), caster spell seeding at chargen, a two-line §16-framed region
  index + stamp rule in Room & Movement. Deferred: latching, depth-range axis, `/spellbook`
  wiring, JSON-manifest libraries, more content.
- **M9 "The Cabinet" (grail, LAST milestone; spec'd in `DungeonState-M9-spec.md`) — BUILT
  (Phases A+B), and LIVE-VERIFIED in SillyTavern (2026-07-03, full 8/8 pass), merged to `main`.**
  The full-screen Gold Box shell, REPARENTING ST's chat rather than mirroring it (the only
  ST-internals coupling in the project). Two layers in `src/cabinet.ts`, same split as display.ts:
  - **`renderCabinet(d, opts)` (pure).** User-chosen "Authentic Gold Box, map-forward"
    layout: left = scene viewport over the `[data-cabinet-chat-slot]` Adventure frame;
    right rail = BIG automap (depth dropdown "Depth N — you" + −/FIT/+ zoom via a
    `--ds-map-zoom` CSS var, scroll-pan) over tabbed Character/Items (+ a disabled Spells
    stub for §13); full-width `>` input row with `[data-cabinet-input-slot]` + EXIT. Panes
    are `panel()` frames filled by the EXISTING renderers. `CabinetOptions` (tab/zoom/depth)
    is VIEW state owned by the render driver — never dungeon state, so rewind is untouched.
    CSS lesson baked in: percentage heights don't resolve inside flex-sized parents;
    flex-size every level. Tests in `tests/cabinet.test.ts`.
  - **`bootstrapCabinet(store, pack, warn, display)` (guarded ST glue).** V1 rehomes
    `#sheld` WHOLE (chat + native input keep ST streaming/swipes/edit/slash-autocomplete;
    no custom-input seam), then moves `#form_sheld` into the input row; comment markers
    remember home and disengage restores ST pixel-perfect. Hard reqs enforced: toggle
    default-OFF ("Cabinet" button via `appendInexistentScriptButtons` — NOT
    `replaceScriptButtons`, which would clobber Display's — + `/cabinet`, localStorage
    `ds-cabinet-on`); desktop-only (≥1024px parent width, resize reconciler drops out
    below); fail-safe (missing `#sheld`/`#chat` ⇒ warn + refuse; engage errors ⇒ restore);
    zero engine coupling. Mutual exclusion: engaging calls `display.setVisible(false)`
    (bootstrapDisplay now returns a `DisplayHandle` — session-only, doesn't clobber the
    user's sticky pref). Per-turn `refresh()` (on runtime's onRefresh bus) re-renders ONLY
    the data panes by transplanting from a detached template — the chat/input slots holding
    ST's nodes are never re-rendered; map pan survives refresh.
  - **Look/spike harnesses** (zero-ST iteration): `npm run build:mockup` →
    `dist/cabinet-mockup.html` (fixture world + canned narration through the real
    renderers); `npm run build:spike` → `dist/cabinet-spike.html#off|on|cycle|broken`
    (fake-ST DOM driving the real bootstrap; console `[spike]` asserts). All four spike
    scenarios PASS headless: engage rehomes both nodes intact, cycle restores the DOM
    exactly (no markers left), broken-ST refuses without touching chat. Verified seams (ST
    1.16.0 local source): `#sheld` > `#chat` + `#form_sheld` (index.html:7903),
    `#sheld` position:absolute (style.css:768), `sendTextareaMessage` reads
    `#send_textarea` / `#send_but` click drives it (script.js:1661/10889 — the deferred
    custom-input fallback). Phase A's mockup also caught + fixed a latent restyle bug
    (double-quoted FONT_FAMILY truncating every panel() inline style; single-quoted now,
    regression-guarded, cherry-picked to main as 77594f8). **LIVE-VERIFIED (2026-07-03):**
    all 8 handover pokes passed — toggle on/off (pixel-perfect restore), full turn loop
    in-shell, swipe/edit/delete consistency, map zoom/pan survive refresh + depth dropdown,
    breakpoint auto-disengage, sticky + default-off, fail-safe refusal. The two
    version-sensitive seams (ST input→send path, clean restore) both held. Deferred polish:
    the DOS-look styling of the rehomed `#form_sheld`/`#send_textarea`.

- **Mobile shell (branch `mobile-shell`; spec'd in `DungeonState-mobile-shell-spec.md`, design in
  `DungeonState-mobile-shell-design.md`) — BUILT test-first, spike/mockup-verified HEADLESS;
  **awaiting the owner's PHONE live-verify** (`HANDOVER-mobile-shell-livetest.md`) — do NOT call
  it live-verified.** The mobile-primary pivot: drawer/tab over ST's native chat (mount strategy
  spec-DECIDED; no `#sheld` reparenting — that stays the Cabinet's desktop move). `src/mobile.ts`,
  the usual two-layer split: **`renderMobileShell(d, {activeDrawer})` (pure)** — a 72px always-on
  Viewport strip (`renderViewport` reused byte-identical, reshaped by scoped structural CSS over
  `panel()`, the M9 pattern), a summonable drawer (Map/Char/Items tiles = existing renderers,
  class-swap tabs, header ✕) that overlays ONLY the chat region, and a 48px tab bar; view state is
  driver-owned, rewind untouched. **`bootstrapMobile` (guarded)** inserts OUR nodes IN-FLOW into
  `#sheld` (strip as first child, bar before `#form_sheld`) so they inherit ST's solved
  soft-keyboard layout — ST's nodes never move; the drawer is the only overlay (absolute in
  `#sheld`, measured offsets, re-measured on refresh/resize); fail-safe engage/disengage incl.
  a restorable `viewport-fit=cover` meta tweak; "Mobile" button (`appendInexistentScriptButtons`)
  + `/mobile`; `display.setVisible(false)` exclusion; rides the runtime `onRefresh` bus.
  **The adaptive-mount reframe:** `createShellWish` — ONE shared sticky wish (`ds-shell-on`,
  migrating legacy `ds-cabinet-on`) width-banded across the two shells (Cabinet ≥1024px, mobile
  <1024px = `CABINET_BREAKPOINT`, imported not duplicated). Bands are exclusive by construction,
  so crossing the breakpoint SWAPS mounts instead of dropping to plain chat, and mutual exclusion
  needs no cross-calls; `bootstrapCabinet` gained an optional `wish` param (absent ⇒ private
  legacy wish, byte-identical M9 behavior — its spike still passes 4/4). `style.ts` gained
  `MOBILE_TRACK_CSS` (additive): ≥44px tap targets, `touch-action:manipulation`, safe-area
  `env()` with 0px fallbacks, and a drawer-scoped legibility floor over the renderers' inline
  10–12px sizes (legibility beats pixel-authenticity at 6"). Harnesses mirror the Cabinet's at a
  phone viewport: `npm run build:mobile-mockup` (`#rest|#map|#character|#inventory|#dark`) +
  `npm run build:mobile-spike` (`#off|#on|#drawer|#cycle|#broken|#wide|#handoff`); all 7 spike
  scenarios PASS headless (incl. the wide↔narrow Cabinet⇄mobile hand-off) and phone-viewport
  screenshots live in `mobile-shell-shots/`. Renderers/schema/applier/parser/preset untouched.
  Deferred: swipe-down dismissal, drawer map zoom, Spells tab (waits for `class-cartridges`),
  default-ON on phones, native-input DOS skin, retiring `bootstrapDisplay`'s (now moot) narrow mode.

- **Room occupants (branch `occupants`; spec'd in `DungeonState-occupants-spec.md`) — BUILT
  test-first, full suite green (284 tests) + typecheck clean, awaiting ST live-verify
  (`HANDOVER-occupants-livetest.md`).** The persistent-agents layer: rooms gain `occupants[]` —
  NPCs, merchants, latent/fled monsters that outlive the encounter. Its OWN array, never overloaded
  onto `contents` (agents have a stance, can fight, can own things; `contents` is inert objects).
  `OccupantSchema` (schema.ts): globally-unique `id` SHARED across the lifecycle, `role`
  (monster/npc/merchant — no "questgiver", §16), `disposition` enum + a `faction` pointer to the
  existing root standing (personal stance on the instance, tribal stance at the root — no double
  home), nullable hp named to match `CombatMobSchema`, tracked `inventory` (ItemSchema[]), M7
  `tags`+`sprite`, `notes`. **Engagement is DERIVED** (an occupant is engaged iff its id is in
  `combat.mobs` — no `engaged` flag, no desync surface, rewind-correct for free); the occupant
  record STAYS in the room while engaged and every renderer filters engaged ones out (no id renders
  twice). **Lifecycle** (applier.ts, mirroring/extending `applyDeaths`): *promotion* — a
  `combat.mobs` insert reusing an occupant id links inline, occupant state WINS over the model's
  re-roll (wound/name/type/sprite persistence, overwrites logged); *demotion* — folded into
  `remove`, wounds written back before the splice (the safe path is the only path); *flight* — new
  `applyFlights` pass turns an ad-hoc mob marked `status:'fled'` into a latent hostile occupant
  here; *death* — `applyDeaths` extended to remove the home occupant and spill its tracked goods
  into `contents` (conservation; monsters carry `[]` so lazy-reveal loot is unchanged). Four guards
  (§3): `occupants` joins `MUTABLE_ROOM_FIELDS`; occupant-id uniqueness on insert; promotion
  locality (a mob insert for an occupant in ANOTHER room is blocked — the one genuinely
  double-existing shape); occupant hp clamp; `move`'s equip-reset guarded to keys the object HAS
  (so relocating a figure grafts no junk). Pass order: model cmds → deaths → **flights** → light →
  skillranks. **Shops = the `move` verb** (two relocations; gold is already an item stack; prices
  model-adjudicated; no currency/price-table engine). **Renderers** (`src/occupants.ts`, pure):
  `renderPresence` (model-facing `Present:` line in `[CURRENT STATE]`, ids-first, stock + faction
  label inline, NOT lit-gated) + `renderFigures` (player-facing `Figures:` footer line, lit-gated
  by footer.ts like contents, non-engaged only); both filter engaged via derived `isEngaged`.
  `resolveSprites` (sprites.ts) extended to lock a sprite onto each occupant (own tags → bestiary
  via `type` → generic/null), so one goblin keeps one face across its occupant→mob→occupant life;
  runtime picks this up for free (already calls resolveSprites). Map hover (map.ts) names figures
  for visited rooms. Preset (rule 4 mutable list, rule 6 promotion+flight, new **rule 9** figures +
  trade + §16 tone). Untouched: parser, store, runtime, rewind, display/cabinet/mobile,
  cartridges/library. Deferred: occupant portraits in viewport/panels (M7 lock persisted, pure
  rendering later — decide with the shell), map-hover engaged filter, hearing-in-the-dark,
  wandering/schedules, the `{kind:'occupant'}` goal observable (goals v2). NEXT downstream:
  fast-travel (hazard scan reads `occupants[]`), then goals.

- **Extension port Phase 1 (branch `extension-port`; assessment in
  `DungeonState-extension-assessment.md`, build spec in `DungeonState-extension-port-spec.md`) —
  BUILT test-first (315 tests + typecheck green), awaiting the live-verify matrix
  (`HANDOVER-extension-port-livetest.md`).** DungeonState as a first-party ST UI extension,
  Tavern Helper demoted to dev tooling. `runtime.ts` shed its bootstrap: platforms live in
  `src/platform/` — `tavern-helper.ts` (moved verbatim; `build:script`'s entry) and
  `st-extension.ts` (`bootstrapExtension`, entry via `src/extension.ts` → committed
  `dist/index.js`, `manifest.json` at root; `build:extension`). The ST platform touches ST ONLY
  through `SillyTavern.getContext()` + two DOM mounts (wand menu `#extensionsMenu`, settings
  drawer `#extensions_settings2`); storage is byte-compatible with the TH builds (chat scope =
  `chat_metadata.variables`, snapshots = `chat[mid].variables[swipe_id]` in TH's exact shape) so
  pre-port chats keep state + rewind history. The two ported semantics, both unit-tested:
  (1) `chat_metadata` is REASSIGNED per chat switch → adapters re-read `getContext()` at every
  access, nothing cached; (2) the extension boots once per page (TH re-booted per chat) →
  `CHAT_CHANGED` → `refreshInjection()` re-derives injection/panels/chargen-gate per chat.
  `ButtonHost` (`src/buttons.ts`) is the one shell seam added (TH host reproduces the historical
  replace-first/append order; ST host = wand entries + drawer buttons, threaded like
  `pack`/`wish` — shells fall back to TH globals when absent). Coexistence guard
  (`platform/guard.ts`): first bootstrap claims the page window, the other refuses —
  transition sessions can't double-apply (NOTE: pre-guard TH pastes don't check it; disable the
  TH script before installing, per the handover). Plus `/dungeon-debug` (tree dump popup; the
  variable-inspector stand-in on the phone). Injection maps to `setExtensionPrompt`
  (key `DUNGEONSTATE_dungeon_state`, IN_CHAT, system); footer embed = `chat[mid].mes` (+ current
  swipe copy) + `updateMessageBlock` + debounced `saveChat` — the one version-sensitive seam,
  verified against ST 1.16.0 source (line refs in the spec). Deferred to Phase 2/3 (assessment
  §5–6): prompt-fragment modularisation / mapper-only mode, module manifest, JSON content packs,
  TH-target retirement + `release` default branch (on live-verify pass).

### The roadmap branches (kept isolated for clean playtest bug-attribution)
Three in-flight branches off `m8-display`, each a distinct concern so a bug surfaces against one
change-set: **`m8-display`** (PR #1) = deterministic — footer fix + M8 panel + items/light engine;
**`resolution-philosophy`** = narrative — §17 Rule-of-Cool/fail-forward/dead-ends preset edits;
**`restyle`** = presentation — the Gold Box appearance pass above. `display.ts` lives only on
`m8-display`, so the latter two branch from it, not `main`.

### The preset fork

`DungeonSIM-Phase2.json` is generated, never hand-edited — change the prompt strings in
`tools/build-phase2-preset.py` and re-run `python tools/build-phase2-preset.py`. The script
asserts each anchor is unique and that no Phase-1 emission text survives. Mutation-command
paths in the preset are written relative to the dungeon root (no `dungeon.` prefix), matching
the applier. The preset *requires* the script: it instructs the model to read a
`[CURRENT STATE]` block that the runtime injects each turn (depth injection via
`injectPrompts`, content from `renderInjection`) — there is no `{{dungeon_state}}` macro.

The applier is the pure core: `applyCommands(dungeon, commands)` deep-clones its input,
enforces the five §5 invariants, and returns `{ dungeon, delta_log, blocked, desync }`.
Blocked invariants and old-value desyncs are pushed to `delta_log` (prefixed `[BLOCKED]` /
`[DESYNC]`) and to an injectable `warn` logger; the tree is never corrupted and nothing throws.
Runtime glue (event hooks reading/writing chat-scope vars) builds a `VariableStore` from
`getVariables`/`replaceVariables` and calls `processMessage` — see the snippet at the top of
`src/store.ts`.

**Items, rooms-as-containers & the script-owned light economy (post-M8 engine work).**
- `ItemSchema` is one unified object shape used by BOTH `player.inventory` and a room's
  `contents` (rooms are real containers now) — so drop/pick-up is just relocating an object
  between those arrays. Items carry `kind` (item/corpse/feature/trap), `equipped`/`worn`,
  `charges`, and light-source `lit`/`fuel`. (`InventoryItemSchema`/`RoomContentSchema` are
  back-compat aliases of `ItemSchema`.)
- The applier resolves **id-keyed array paths** (`inventory.torch_1.lit`, `combat.mobs.<id>.
  hp_cur`) → concrete index, so the model addresses any array element's field by id; an
  unresolved id is blocked, never corrupts the tree.
- **`move` is now implemented**: `_.move('inventory.torch_1', 'rooms.R05.contents')` relocates
  an object between containers with its state intact (un-equipping it) — the primitive for
  drop/stash/pick-up; the model can't do this with remove+insert because `fuel` is script-owned.
- **Light is script-owned and derived**: a torch is an Item with `lit`+`fuel`; each turn
  `applyCommands` burns every lit source by the `meta.turn` delta, removes spent ones, and
  recomputes the top-level `light` block from whatever is lit in the player's pack or current
  room (strict — nothing lit ⇒ `light: null`). The model NEVER writes `light`/`fuel`/ticks; it
  only flips `lit` and moves the torch. This kills tick-drift and makes snuff/relight and
  lay-down-while-it-keeps-burning work. (Migration: an in-progress save with a lit torch in the
  old `light` block but no `lit` item goes dark next turn — relight it.)
- **Ambient room light** (additive engine work): `RoomSchema.ambient_light` is a *string* —
  non-empty DESCRIBES a room's own light (a shaft of daylight, lava glow, a perpetual
  altar-flame) and lights it with no torch and no fuel cost; `''` (default) = ordinary dark
  room. `deriveLight` falls back to ambient when nothing is carried/lit, emitting the
  description as the `light.source` with `ticks_remaining: null` (fuel-less → never counts
  down; the `light.ticks_remaining` schema field is now nullable, and footer/inject omit the
  "(N left)" when null). A carried/here lit source still wins over ambient. Set at room
  creation via `_.assign` only (it's not in the rule-4 mutable-subfields whitelist). The preset
  seeds R01 with `ambient_light` (starting room always lit + a "your torches are unlit" hint)
  and lets the model add it to any room it authors. Additive + defaulted ⇒ old saves read dark.
- **Death drops corpses (script-owned)**: `applyDeaths` (post-apply pass, runs before the light
  economy) converts any combat mob the model marked `status:'dead'` into a `kind:'corpse'`
  Item in the player's current room `contents`, then removes it from `combat.mobs`. Idempotent
  (won't duplicate an existing `<id>_corpse`). Fleeing/despawn stays a plain `_.remove` (no
  body), so ONLY an explicit death-mark drops a corpse — the "a slain thing leaves a body"
  bookkeeping no longer depends on the model remembering it (the playtest bug: a killed goblin
  left no corpse because nothing told the model — or the script — to make one). Loot stays
  model-driven via **lazy reveal**: the fresh corpse holds nothing; when the player SEARCHES a
  body the model `_.insert`s what it carried into the room's contents (takeable, shown in
  `Here:`) — never straight into inventory. Split along the project's line: script owns *the
  body exists*, model owns *what's on it*. Preset rule 6 + the Death section teach this.
