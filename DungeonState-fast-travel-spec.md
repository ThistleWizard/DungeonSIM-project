# DungeonState — Fast travel: scoping spec (v1 slice)

*Jump to a KNOWN room, ADJUDICATED — never a free teleport. Goal-driven play means walking back
and forth between rooms and people; generating a model turn per already-explored room is tedium,
but skipping the world's teeth (traps, lurkers, burning torches) would be a teleport. The locked
decisions — invoke by room number or description plus click-to-move on the map; the SCRIPT owns
pathfinding/legality/hazard-scan/cost over the authoritative graph; the MODEL owns description
resolution and interruption adjudication, fed the script's computed facts; cost rides the
script-owned light economy as an N-tick burn — are taken as given; this spec decides everything
inside them.*

**Dependency, stated up front:** the hazard scan reads `rooms.*.occupants[]` from
`DungeonState-occupants-spec.md`. Build occupants first; fast travel is a consumer. (Traps need
nothing new — they are already `contents` items.)

**One-line scope:** a pure `src/travel.ts` (BFS `findPath` over the exits graph honouring the
knowledge model, `scanHazards` over traps + hostile occupants, `travelCost`, intent parsing, and
a `[TRAVEL]` block renderer); the runtime injects the block when the pending player message
carries a travel intent, the preset teaches the model to narrate/interrupt against it, and the
model emits the resulting `player.location` set (full or stop-point) + `meta.turn` advance (the
script's computed N — which the existing light economy then burns, for free); a map click
populates the input with a canonical travel line (never auto-sends) and `/travel` gives the same
seam a keyboard path. **Zero schema changes, zero applier changes, zero stored view-state** —
everything is derived per prompt-assembly, so rewind-correctness is free by construction.

---

## 1. The division of labour (the whole design in one table)

| Concern | Owner | Why |
|---|---|---|
| Path over the rooms graph | **Script** (BFS) | The script holds the authoritative, COMPLETE topology; the model sees only the thin `[CURRENT STATE]` room. Asking it to pathfind a graph it half-remembers is re-inviting exactly the drift Phase 2 exists to kill. |
| Legality (known room, open route) | **Script** | Mechanical facts of tracked state: room exists, exits traversable. Refusal is deterministic and free (no tokens). |
| Hazard inventory along the path | **Script** | Undisarmed traps and hostile occupants ARE tracked state; enumerating them is a read, not a judgment. |
| Cost (N turns / N light ticks) | **Script computes, model emits** | N = rooms crossed, computed from the path; the model advances `meta.turn` by the stated N (partial N if halted) and `applyLight` burns lit sources by the turn delta — the existing engine, zero new code (§6). |
| Description → room id | **Model** (script assists on names) | "Where I fought the wight" lives in the fiction only the model holds. But room NAMES are tracked, so the script fuzzy-matches those first and upgrades most descriptions into the computed lane (§3). |
| Interruption (halt or push through) | **Model** | Whether the pit trap or the lurking goblin STOPS you is adjudication — §16 says hazards can stop you because they are there, and equally may not. The script hands facts; it never decides drama. |
| Narration of the journey | **Model** | Obviously. Terse by instruction — the point is skipping tedium, not compressing it into equal tokens. |

## 2. The pure core — `src/travel.ts`

Mirrors how `computeLayout`/`renderMap` walk the graph: pure functions over `rooms`, no ST, no
DOM in the core, deterministic, fully Vitest-able.

- **`passable(exit): boolean`** — an edge is traversable iff `exit.to != null` (the destination
  is DISCOVERED; a `?`-stub is not a route) AND `exit.state ∉ {locked, barred, hidden}`.
  Reasoning per state: `hidden` is excluded above all — **pathfinding must not leak secrets**
  (routing a player through a secret door they haven't found would out-inform the map's own
  three-layer knowledge model); `locked`/`barred` are excluded even if the player carries the
  key, because key-fitness is fiction the script can't judge — the refusal message names the
  obstruction and the player walks there manually to deal with it (a legitimate dead-end-ish
  outcome, per the resolution philosophy); `closed` is passable (doors open); `open`/`broken`
  pass. `category` is irrelevant once `to` is known — traversed stairs and portals are known
  wiring and legal route segments, so cross-depth travel works with no special casing.
- **`findPath(rooms, from, to): string[] | null`** — plain BFS (shortest in rooms crossed; no
  weights v1), neighbour expansion in sorted-direction order so equal-length paths resolve
  deterministically (testability + stable narration on regenerate). Returns the inclusive room
  id sequence, or null. No route ⇒ the block renders a refusal with the best reason it can
  cheaply name (unknown room / no discovered connection / the connecting way is locked).
- **`scanHazards(d, path): Hazard[]`** — for each room AFTER the start (the player's current
  room is already survived): live traps = `contents` items with `kind:'trap'` whose `notes` does
  not contain `'disarmed'` (today's convention from the thief cartridge — see Deferred for
  canonizing it); hostile presences = that room's occupants with `disposition:'hostile'`
  (engaged is impossible off the current room, so no filter needed; `wary` doesn't exist in the
  occupant enum and neutral/friendly figures are not hazards — you walk through the smith's
  forge freely, and the model still sees them in `Present:` if it wants a beat). Each hazard
  carries `{ room, kind: 'trap'|'hostile', id, name, note }` so the block can render ids the
  model can act on.
- **`travelCost(path): number`** — `path.length - 1` (rooms entered). One room = one turn is the
  game's existing time grain (the light economy's tick already equals a turn); no per-room
  terrain weighting v1.
- **`parseTravelIntent(text, d): { targetId } | null`** — matches the canonical line
  (`travel to R05`, case-insensitive, id validated against `rooms`) and the assisted-name form
  (`travel/return/head back to <fragment>` where `<fragment>` uniquely case-insensitive
  substring-matches ONE visited room's `name`). Ambiguous or unknown ⇒ null (falls to the model
  lane, §3 — the script never guesses a destination). Pure, so the whole grammar is table-tested.
- **`renderTravelBlock(d, intent): string`** — §4.

## 3. Invocation — two lanes that converge on one seam

**Lane 1 (computed): the canonical line.** The single detection seam is a plain-text player
message containing `travel to <room>` — produced three ways:

1. **Typed free** — "travel to R05" or "travel to the Fungal Cellar" in a normal message.
2. **`/travel <id|name>`** — a real slash command (registered via the `commands.ts` pattern).
   Its callback validates script-side and, when legal, POPULATES `#send_textarea` with the
   canonical reviewed line (`Travel to R05 — the Fungal Cellar.`) for the player to send; when
   illegal it refuses instantly with the reason (toast/popup), costing zero tokens and zero
   chat noise. The command never sends — it is a validator + composer.
3. **Click-to-move** — §5; also populates, never sends.

**Why populate-the-input rather than intercept-and-inject directly from the command:** a slash
command's execution produces no chat message, but the JOURNEY must be a model turn (narration +
mutations). Routing everything through one canonical *player message* means one detection seam,
one preset rule, a natural review step (the "do NOT auto-send" requirement satisfied
structurally), and — decisive — the authoritative computation happens at GENERATION time, not
click time, so state changes between composing and sending (or a swipe/regenerate re-running the
turn) always recompute against current truth.

**Lane 2 (model-resolved): deep-fiction references.** "I go back to where the wight fell"
matches nothing script-side (no id, no unique name). No `[TRAVEL]` block injects. The preset
(§7) teaches the fallback: resolve the place from your own fiction; if it is a known room, apply
the same travel discipline unaided — terse narration, halt at hazards YOU know of, set
`player.location`, advance `meta.turn` by rooms crossed (your best count). This lane is honestly
weaker (model-counted cost, model-remembered hazards) and that is accepted v1: the script-side
name matching upgrades the large majority of real descriptions ("the entrance of the crypt" hits
a room NAME) into lane 1, and the preset nudges the model to answer a vague reference with the
canonical form when unsure ("you could *travel to R03 — Crypt Entrance*"), teaching the player
the cheap lane exists. A model-emitted query handshake (model asks the script for a path
mid-turn) is over-engineering for the residue — deferred with a recommendation against.

## 4. The `[TRAVEL]` block — the hand-off, and why it stores nothing

**When:** at prompt assembly, iff the LAST chat message is a player message whose text parses to
an intent (`parseTravelIntent`). `renderInjection` gains an optional `pendingText` input
(runtime reads the last message at `GENERATION_STARTED`, the same event that already refreshes
the injection); the block appends after the state block + cartridge sections — one string, one
refresh path, the cartridge precedent. After the AI answers, the last message is no longer a
player message ⇒ the block vanishes from the next assembly with no cleanup. On swipe/regenerate,
M5 has already rolled chat scope back to the pre-turn baseline BEFORE the injection refresh, so
the block recomputes against pre-turn state and the re-roll sees exactly what the first roll
saw. **No travel state is ever written anywhere** — no pending-journey field, no flag — so there
is nothing to snapshot, restore, or desync: rewind-correctness by construction, the derived-only
lesson a third time.

**Shape** (grammar of the state block; ids everywhere the model must act):

```
[TRAVEL — engine-computed; the player is fast-travelling. Obey over your own map memory.]
Target: R07 "Fungal Cellar" — known route, 4 rooms.
Path: R03 -> R02 -> R05 -> R07
Hazards on the path (exhaustive for known state — do not invent others):
  R05: trap "pit trap" (live); hostile: goblin_03 "scarred goblin" (fled here, wounded)
Light: torch_1 has 3 ticks; the full journey costs 4 — it will die en route.
Resolve: narrate the passage TERSELY (no room-by-room scenes). You MAY halt at a hazard room —
then _.set('player.location','R03','R05') and _.add('meta.turn', 2);//rooms crossed, and play
the situation. Otherwise _.set('player.location','R03','R07') and _.add('meta.turn', 4). Quiet
rooms pass in silence.
```

Or the refusal variant, which the model turns into in-fiction refusal instead of improvising:

```
[TRAVEL — no route]
Target: R09 — you know of it, but no discovered, unobstructed way connects here to there
(the portcullis south of R05 is barred). Do not teleport the player; say why the way is shut.
```

The mutation lines are spelled out IN the block — the goals-spec trick (lifecycle grammar rides
the section, not the always-on preset), so the always-on preset teaching stays two lines (§7)
and the exact old-value for the location `set` is pre-filled by the script (it knows the current
location), removing the one desync the model could plausibly fumble on a long jump.

The `Light:` line renders only when a carried lit source's `fuel < cost` — the model then
adjudicates pressing into darkness or halting where the light dies; the script does not decide
that either. (The burn itself needs no line: it follows from the turn advance, §6.)

## 5. Click-to-move — the hooks already exist

`renderMap` already wraps every room in `<g data-room-id="...">` with a `<title>` (placed for
"M8 wiring", now cashed in). One self-guarding DOM helper in travel.ts, `wireMapTravel(root,
setInput)` — the `fillSprites` pattern exactly: called after every map render (display panel
refresh, cabinet map pane refresh, `/map` popup), it attaches a single delegated click listener
per container (idempotent via a data-flag) that walks `closest('[data-room-id]')`, ignores the
current room, and calls `setInput` with the canonical line for that id. `setInput` is the
injected seam: the bootstrap implementation writes `#send_textarea` (the M9-verified input node,
reached via `parent.document` like the display mounts) and dispatches an `input` event so ST's
own listeners (send-button state, autosize) wake up. **Populate only — never send:** the player
reads `Travel to R05 — the Fungal Cellar.` sitting in their input and presses send themselves;
review is the §16-adjacent courtesy (the UI proposes, the player disposes) and the safety
against a misclick teleporting a session. Undiscovered-exit `?`-stubs carry no `data-room-id`,
so they are unclickable for free; clicking a known-but-unreachable room composes the line anyway
and the send-time computation renders the refusal block — same seam, no special case.

## 6. Cost and the light economy — the tie-in that costs zero code

The applier already burns every lit source by the `meta.turn` DELTA between input and output
trees (`applyLight`) — built for "long-duration activity" exactly like this. So travel's cost
expression is nothing but the model emitting the script-stated turn advance: `_.add('meta.turn',
4)` on arrival (or the partial count at a halt, also stated in the block). The consequences then
cascade through EXISTING script-owned machinery with no travel-aware code anywhere: torches burn
4 ticks, a spent torch is removed, `light` re-derives at the destination (ambient, carried, or
dark), the footer reports it, and a Mage's conjured light expires mid-journey like any fuel.
This is the acceptance criterion for the whole feature's engine footprint: **if `applyLight`
needed a travel special-case, the design would be wrong.** The one honesty gap — the turn
advance is model-emitted, so an eager model could under-count — is visible in `delta_log`
(every `add` logs) and bounded by the block stating the number; script-owning the advance is a
deferred hardening (§10), not a v1 need, because the §5 posture is "visible, never silent", and
it is.

## 7. The preset teaching — two always-on lines, generated as always

Via `tools/build-phase2-preset.py` (a short Travel clause in the Room & Movement section):

1. The player may FAST-TRAVEL to a known room by id or name ("travel to R05"). When a
   `[TRAVEL]` block is injected it is engine truth: follow its path, hazards, and mutation
   lines exactly; its hazard list is exhaustive — never add an encounter to a computed path,
   and never teleport past a refusal.
2. A travel request WITHOUT a `[TRAVEL]` block (a place named only in fiction): resolve it
   yourself if genuinely known and apply the same discipline — terse passage, halt at hazards
   you know of, set location, advance the turn count by rooms crossed; if unsure which room is
   meant, ask, mentioning the `travel to <id>` form.

Plus the §16 rider inside rule 1's register: hazards interrupt because they are THERE, not to
make the trip interesting; an empty path is a quiet walk. (The heavyweight resolve-grammar
lives in the injected block itself, §4 — the always-on cost stays these two lines.)

## 8. Schema homes — none, and that is the finding

Fast travel adds **no schema field, no applier guard, no clamp, no verb**. The path is computed
from `rooms` (existing), hazards from `contents` + `occupants` (existing + the occupants spec),
cost through `meta.turn` → `applyLight` (existing), the outcome through `player.location` +
`meta.turn` sets (existing, old-value-guarded). The goals spec's argument recurs: the
sanctioned-touch allowance going unused is the strongest evidence the feature fits the engine.
Two candidate touches were considered and declined:

- **A `player.location` existence guard** (block/flag sets to unknown room ids) — genuinely
  attractive general hardening, but it is not travel's (lane 1 validates script-side before the
  model ever acts; lane 2 tolerance matches today's behavior, where an unmapped location renders
  "You are at X (unmapped)" and self-heals when the room is authored). Bundling a cross-cutting
  applier change into a feature that otherwise touches nothing would blur live-test attribution.
  Deferred with a recommendation (§10).
- **A stored "journey in progress" record** for multi-turn travel — rejected outright: v1
  journeys resolve in ONE model turn (arrive or halt), which is what makes zero-stored-state —
  and therefore free rewind — possible (§4).

## 9. Modules, tests, sequence

**New:** `src/travel.ts` (pure core: `passable`, `findPath`, `scanHazards`, `travelCost`,
`parseTravelIntent`, `renderTravelBlock`; plus the self-guarding `wireMapTravel` DOM helper —
the sprites.ts file shape: pure core + one guarded DOM function); `tests/travel.test.ts`.

**Touched:** `src/commands.ts` (`registerTravelCommand` — validator/composer with an injected
`setInput` dep; registered from `registerAllCommands`), `src/store.ts` (`renderInjection` gains
optional `pendingText`; appends the travel block last — state → cartridges → travel), 
`src/runtime.ts` (read the last message's text + role at injection refresh; thread `setInput`
into command bootstrap; call `wireMapTravel` where map renders land — display/cabinet refresh
already flow through `onRefresh`), `tools/build-phase2-preset.py` (+ regenerated preset),
`tests/commands.test.ts`, `tests/store.test.ts`, `tests/runtime.test.ts`, `CLAUDE.md`,
`DungeonState-Design.md` §15. **Untouched:** schema.ts, applier.ts, parser, rewind, map.ts
(the hooks it emits are already sufficient), sprites, cartridges, footer, inject.

**Test plan (written first):**

- *findPath/passable* — shortest path on a fixture graph; deterministic tie-break (two equal
  routes always yield the same one); disconnected ⇒ null; `to:null` stubs never traversed;
  locked/barred exits break routes; **hidden exits never traversed even when they are the only
  link (the no-secret-leak property, pinned by name)**; closed doors pass; cross-depth via
  discovered stairs; portal edges route once `to` is known; from === to ⇒ single-room path,
  cost 0.
- *scanHazards* — live trap flagged, `notes:'disarmed'` skipped (substring, case-insensitive);
  hostile occupant flagged with id; neutral/friendly not flagged; start room excluded,
  destination included; multiple hazards in one room; empty path ⇒ [].
- *parseTravelIntent* — id form (case variants, punctuation); unique visited-name substring
  match; ambiguous name ⇒ null; unknown id ⇒ null; unvisited room's name ⇒ null; non-travel
  text ⇒ null; `combat.active` ⇒ refusal intent (no route offered while in combat — the block
  renders "you are in combat", the one legality rule beyond the graph).
- *renderTravelBlock* — header + Path + exhaustive-hazards line + pre-filled mutation lines with
  correct old-value and both turn counts; refusal variant names the obstruction; fuel-warning
  line present iff carried lit fuel < cost; block never contains the word "quest" (register
  discipline, same grep-test as goals).
- *commands* — `/travel R05` legal ⇒ `setInput` called with the canonical line, nothing sent;
  unknown/ambiguous/no-route ⇒ refusal via display dep, input untouched.
- *wireMapTravel* — fake DOM: click on `[data-room-id]` composes the right line; current room
  ignored; double-wiring guarded; no DOM ⇒ no-op (Vitest-import harmless).
- *store/runtime* — injection contains `[TRAVEL]` iff pending last message is a user message
  matching an intent; absent after an AI turn; section order state → cartridges → travel;
  recompute-on-regenerate (baseline-rolled state yields the same block — the rewind-free
  property, proven not asserted).

**Sequence (after the occupants build merges):** travel.ts pure core (+tests) →
renderTravelBlock (+tests) → store/runtime pendingText seam (+tests) → `/travel` command +
`wireMapTravel` (+tests) → preset generator + regen → docs → `HANDOVER-travel-livetest.md`
(live pokes: id travel, name travel, click-to-move populate, hazard halt at a fled goblin,
refusal on a barred route, torch dying en route, swipe-recompute).

## 10. Deferred, with recommendations

- **Script-owned turn advance** — an applier pass that applies the computed cost itself instead
  of trusting the model's `_.add`. Needs the applier to know a travel happened (a marker or a
  location-delta heuristic) — real coupling for a gap that is already visible in `delta_log`.
  Gate on live evidence of under-counting; if built, prefer deriving N from the location change
  against a path recomputed at apply time (still zero stored state).
- **`player.location` existence guard** — the general hardening declined in §8; worth doing as
  its own tiny change-set (warn-flag, not block, since "move then author the room next turn" is
  a tolerated model habit today). Recommend bundling with the next applier-touching milestone.
- **Wandering encounters / respawn en route** — the deliberate v1 exclusion: the hazard list is
  exhaustive for KNOWN state, because predictability is the feature's contract (you fast-travel
  to skip SOLVED space). Random en-route encounters belong to the occupants spec's deferred
  ecology pass (script-owned wandering), where they would surface as an occupant being IN a path
  room — automatically caught by `scanHazards` with zero travel changes. That composition is the
  recommendation: build ecology, not travel-specific randomness.
- **Key-aware pathing** — routing through a locked door whose key the player carries. Requires a
  tracked key↔lock binding that doesn't exist (`lock:'key'` names no key id). If lock content
  ever earns a `key_id`, `passable` gains one clause; until then the refusal message is the
  feature.
- **Weighted/pretty routing** — preferring lit or hazard-free routes at equal length, terrain
  costs, stairs costing extra ticks. No play evidence wants it; BFS simplicity is worth more.
- **Multi-turn journeys** (very long paths resolving across several model turns, camp-en-route)
  — would require stored journey state and rewind treatment (§8); do not build until single-turn
  travel proves too coarse in live play.
- **A model→script path-query handshake** for lane-2 residue (§3) — recommend against
  permanently: the name-assist plus the "ask, mentioning `travel to <id>`" nudge covers the
  residue at zero architecture.
- **Canonize the disarmed-trap convention** — `notes` substring works but is prose-shaped state;
  if traps grow mechanics (thief content v2), promote to a boolean/`charges` convention and
  update `scanHazards`'s one predicate. Flagged to the occupants/content owners.
