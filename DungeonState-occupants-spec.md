# DungeonState — Room occupants: scoping spec (v1 slice)

*The persistent-agents layer: rooms gain AGENTS (NPCs, merchants, latent/fled monsters) that
outlive the encounter and the visit. This is a DECIDED, foundational feature — it sits upstream
of the goals system (people are what most goals are about) and of fast travel (hostile figures
along a path are the hazard scan's second input; see `DungeonState-fast-travel-spec.md`, which
treats this spec as a dependency). The locked design decisions — occupants are their OWN array,
never overloaded onto `contents`; the occupant ↔ `combat.mobs` lifecycle mirrors `applyDeaths`;
shops ride `move` + the existing gold item stacks; sprites extend M7 — are taken as given; this
spec decides everything inside them.*

**One-line scope:** an additive `rooms.*.occupants[]` array of agent records (`OccupantSchema`);
`combat.mobs` stays the TRANSIENT combat view and `occupants` becomes the PERSISTENT home, with
engagement DERIVED (same id present in both), promotion linked at insert time, demotion folded
into `remove`, and death extending the existing `applyDeaths` pass (corpse + script-conserved
tracked goods); merchants carry a real `ItemSchema[]` inventory traded via the existing `move`
verb with model-adjudicated prices; occupants render as a model-facing `Present:` line and a
lit-gated player-facing `Figures:` footer line; `resolveSprites` extends to occupants so the
sprite lock survives the whole lifecycle.

**Build assumption, flagged up front:** written against `main` + the pending `class-cartridges`
merge (the shipped-content baseline). Nothing here imports from that branch; the only soft seam
is preset-builder anchor placement (§8). If the goals build lands first, the two compose without
contact — occupants add no injection section the goals spec orders against, and goals add no
room field.

---

## 1. The schema — what an occupant is, and why it is not `contents` (the given, defended)

`contents` holds INERT floor objects: things with `qty`, `equipped`, `fuel` — things the light
economy burns, the stack-merger merges, and the `Here:` line lists as *stuff*. An agent shares
none of that grammar: it has a stance toward you, it can enter combat, it can own things. Folding
agents into `contents` as a fifth `kind` would poison every existing consumer (the light scan,
stack merging, the corpse pass, `Here:` rendering) with "unless it's an agent" branches, and
would put mutable social state inside the array whose discipline is *append-only-ish inert
objects*. A separate array keeps both disciplines clean and both renderers dumb. (The precedent:
`combat.mobs` was never an `Item` either.)

```ts
export const OccupantSchema = z.object({
  id: z.string(),                 // GLOBALLY unique instance id, e.g. "korag_smith", "goblin_03"
  name: z.string(),
  role: z.enum(['monster', 'npc', 'merchant']).default('npc'),
  disposition: z.enum(['hostile', 'neutral', 'friendly']).default('neutral'),
  type: z.string().default(''),   // bestiary key when one applies ('' = none; NPCs usually none)
  faction: z.string().default(''),// root `factions` key ('' = unaffiliated)
  hp_cur: z.number().int().nullable().default(null), // null = never mattered yet
  hp_max: z.number().int().nullable().default(null),
  status: z.string().default(''), // 'wounded', 'sleeping', 'fled here', ...
  inventory: z.array(ItemSchema).default([]), // TRACKED goods (merchant stock, carried keys)
  tags: z.array(z.string()).default([]),      // M7 sprite vocab (falls back to bestiary tags)
  sprite: z.string().nullable().default(null),// locked sprite ref — carried across the lifecycle
  notes: z.string().default(''),  // one-line adjudication memory ('owes you a favor')
});

// on RoomSchema:  occupants: z.array(OccupantSchema).default([])   // additive; old saves read []
```

Field-by-field reasoning:

- **`id` is globally unique and SHARED across the lifecycle.** The same string identifies the
  agent as an occupant, as a combat mob while engaged, and (suffixed `_corpse`, the existing
  `applyDeaths` convention) as a body. Identity preservation across promote/demote is not a
  mapping table — it is *one id in two arrays*, which is also what makes engagement derivable
  (§2). Globally unique (not per-room) because the id-keyed path resolver and the lifecycle
  linking both match by bare id, and because an agent can MOVE between rooms (`_.move`).
- **`role` has three values, and none of them is "questgiver".** `monster` (a creature; usually
  carries `type`), `npc` (a person/presence), `merchant` (an npc the trade grammar applies to —
  the one role distinction a RENDERER acts on, §6). "Questgiver" is deliberately absent: the
  goals spec eradicates the word "quest" from schema and injection as §16-hostile, and a role
  that bakes *content dispenser* into an agent's schema identity is the same railroading in a
  different field. A person who wants something is an `npc`; the wanting lives in fiction, and
  if the player takes it up it enters `goals` — recorded from play, exactly as designed there.
- **`disposition` is a 3-value enum, NOT a standing-like int — and `faction` is the bridge to
  the int that already exists.** The considered alternative (a per-occupant clamped integer)
  was rejected: it would duplicate the whole `factions` apparatus (clamp, threshold labels,
  `_.add` discipline) per-instance, without its shared meaning — and per-occupant regard shifts
  are rare and coarse (a talked-down wolf goes `hostile → neutral`; nobody `+1`s a wolf five
  times). Graded, earned relationship-building is what root `factions` is FOR, so an occupant
  instead carries a `faction` pointer: the renderer shows the live standing label beside the
  personal stance (`friendly; deep_dwarves +2 tolerated`), and the model adjudicates the two
  together (a friendly dwarf cools when the standing goes hostile — prose, not arithmetic).
  Personal stance = enum on the instance; tribal stance = int at the root; no double home.
- **`hp_cur`/`hp_max` nullable, default null.** An agent that has never been fought has no
  meaningful hp — null means "unset until it matters". First promotion fills them (from the
  model's insert, or the bestiary `hp_base`); demotion writes the wounds back (§2). Named to
  match `CombatMobSchema` exactly so promote/demote is a field-copy, not a translation.
- **`inventory` reuses `ItemSchema` wholesale.** A merchant's stock, a gatekeeper's key — real
  tracked objects in the same shape as everywhere else, so `move` (with its stack/count
  handling) is the entire trade mechanic (§4) and death-conservation is an array relocation (§2).
- **`tags` + `sprite`** — §5. `sprite` must live here (not only on the mob) or the M7 lock dies
  every time combat ends: the same goblin would re-roll its face on re-encounter.
- **`notes`** — the one freeform field, mirroring `Item.notes`: cheap adjudication memory the
  model reads back from `Present:` ("saw you rob the shrine") without a memory subsystem.

**What an occupant deliberately does NOT carry:** no dialogue state, no schedule, no home-room
field, no per-occupant standing int (above), no `engaged` flag (§2 — derived), no price list
(prices are adjudicated, §4). Every one of these is a subsystem the schema would be promising.

## 2. The lifecycle — occupant ↔ mob ↔ corpse (the core of this spec)

Three stations, mirroring and extending the `applyDeaths` precedent:

```
rooms.<rid>.occupants[]  ──promote──▶  combat.mobs[]  ──die──▶  rooms.<rid>.contents[] (corpse)
        ▲                                   │
        └───────────── demote ◀─────────────┘        (flee / pacify / talk down)
```

**The load-bearing decision first: engagement is DERIVED, not stored.** An occupant is "in
combat" iff `combat.mobs` contains its id. The occupant record STAYS in the room's array while
engaged (it is the persistent home; nothing is ever in limbo), and every renderer filters
engaged occupants out of room-presence lines because they render under `Combat:` instead. The
rejected alternative — an `engaged: boolean` on the occupant — is mutable duplicate state: it
can desync from `combat.mobs` (a plain `_.remove` orphans it), it needs a reconciliation pass to
self-heal, and it buys nothing the id-intersection doesn't already give. Derived-only is the
cartridge-selection lesson applied again: no latch, no desync surface, rewind-correct for free
(whole-tree snapshots keep the two arrays consistent by construction). The double-counting
hazard the design must kill — an agent alive in both arrays at once — is thereby *redefined*
from an illegal state into the NORMAL representation of "engaged", with the invariant moved to
where it belongs: renderers never show the same id twice (§6), and the applier guards the one
genuinely illegal shape (a mob whose home occupant is in a DIFFERENT room, §3).

**Promotion — model-emitted insert, script-linked at apply time.** An encounter starts exactly
the way it starts today: the model emits `_.insert('combat.mobs', {id, type, name, hp_cur,
hp_max, ...})` (+ `combat.active`). The ONLY new teaching is: *when the creature is a listed
occupant, use the occupant's id.* At apply time, an insert into `combat.mobs` whose id matches
an occupant in the player's CURRENT room triggers the script-side link, inline in the insert
(it must run before subsequent commands in the same block address the mob):

- **Occupant values WIN over the model's insert** for `hp_cur`/`hp_max` (when non-null),
  `name`, `type` (when non-''), and `sprite` (when non-null). This is wound persistence as an
  anti-drift invariant: the goblin you left at 3/10 re-engages at 3/10 no matter what the model
  re-rolled; the sprite lock survives (resolveSprites' idempotency then leaves it alone). Any
  overwrite is logged to `delta_log` so a model-vs-stored mismatch is visible, never silent.
- Null occupant hp (never fought) takes the model's inserted values, and those become the
  record on demotion — first blood defines the sheet, then the script owns it.

Why not a new `promote` verb: the shapes differ (an occupant is not a mob), so raw relocation
can't work — but a verb would mean new grammar in the always-on preset for something the model
already does correctly every session. Reusing today's combat-start emission keeps the preset
delta to one clause, keeps ad-hoc (occupant-less) encounters byte-identical to today, and makes
promotion same-turn (the mob exists as soon as the insert lands, so the same mutation block can
already deal damage to it).

**Demotion — folded into `remove`, so the safe path is the only path.** When a linked mob
leaves combat alive, the model emits what it already emits for any departure:
`_.remove('combat.mobs', 'goblin_03');//talked down`. The applier, seeing the removed id has a
home occupant in the current room, performs the write-back BEFORE the splice: `hp_cur`,
`hp_max`, `status`, `sprite` copy onto the occupant; the mob leaves the array; the occupant is
simply no longer engaged (derived). Disposition is NOT script-written — whether the talked-down
wolf is now `neutral` is adjudication, so the model emits that `_.set` separately (or doesn't).
Folding write-back into `remove` (inline, like `remove`'s existing qty logic — it needs the
pre-splice values) means a linked mob's combat-exit can never lose the wounds: there is no
"plain remove" footgun on linked mobs to teach around.

**Flight of an AD-HOC mob — the one new marker, mirroring the death-mark.** A mob with NO home
occupant currently despawns on `_.remove` (correct for "gone forever"). To let a fled monster
PERSIST — the latent-threat case this feature exists for — the model marks it instead:
`_.set('combat.mobs.rat_king.status', '', 'fled');//dove into the drain`. A new post-apply pass
`applyFlights` (running right after `applyDeaths`, before the light economy) converts any
`status:'fled'` mob into a fresh occupant in the player's current room (`role:'monster'`,
`disposition:'hostile'`, hp/type/name/sprite carried, `status:'fled here'`) and removes it from
combat. Exactly the `applyDeaths` shape: model marks intent with one status write; script does
the forgettable bookkeeping; a plain `_.remove` on an ad-hoc mob stays a true despawn. The
demote-vs-despawn line is thus: **linked ⇒ always persists (remove = demote); ad-hoc ⇒ model
chooses (`'fled'` = persist, remove = despawn).** Where a fled thing GOES is v1-simple: the
current room (it "fled here" in the sense of being latent in this space); relocating it deeper
is a model-emitted `_.move('rooms.R05.occupants.rat_king', 'rooms.R07.occupants')` — the same
verb, same shape, both arrays hold `OccupantSchema`.

**Death — the existing `applyDeaths` pass, extended two lines.** A linked mob marked
`status:'dead'` gets today's treatment (corpse Item in the current room, removed from combat)
PLUS: the home occupant is removed from the room's array, and — the conservation rule — every
item in the occupant's tracked `inventory` is relocated into the room's `contents` (stack-merged
by the existing `mergeOrPush` discipline). Tracked objects never evaporate: kill the smith and
his stall of goods is on the floor, visible and takeable. This does NOT weaken lazy-reveal loot:
monsters and most NPCs carry `inventory: []`, so their corpses stay empty and search-loot stays
model-authored, exactly as shipped. The split holds and sharpens: *script owns that the body and
the tracked goods exist; model owns what untracked pockets held.* Death OUTSIDE combat (the
player knifes a sleeping occupant, no encounter) is v1-simple: the model promotes-and-marks-dead
in one block (insert with the occupant id + `status:'dead'` — the passes compose), which keeps
exactly one death path through `applyDeaths`.

## 3. Invariants and applier touches (enumerated, each justified)

1. **`occupants` joins `MUTABLE_ROOM_FIELDS`.** Mutability is the point of the structure
   (disposition shifts, wounds, stock, notes), exactly the goals-record reasoning: the old-value
   check on `_.set` is the honesty mechanism, and rewind is indifferent (whole-tree snapshots).
   Removal of an occupant is legal (people leave, and they leave WITH their goods — that is
   conservation too, the merchant walking off with his stall).
2. **Occupant-id uniqueness on insert.** `_.insert` into any `occupants` array (or into
   `combat.mobs`) with an id already present in any room's occupants or in combat is blocked —
   duplicate ids break id-keyed addressing and the lifecycle linking. (A whole-room `_.assign`
   carrying a duplicate inside its `occupants` payload slips this guard; accepted v1 hole,
   logged here — the room-add path is write-once so the window is one command.)
3. **Promotion locality.** A `combat.mobs` insert whose id matches an occupant NOT in the
   player's current room is blocked (`[BLOCKED] … figure is elsewhere; move it first`). This is
   the one shape where the shared-id representation would genuinely double-exist (latent in R03
   AND fighting you in R07), so it is the one shape the applier refuses.
4. **Occupant hp clamp.** `clampForPath` gains `rooms.*.occupants.<id>.hp_cur` → `[0, hp_max]`
   when both are numeric — the same rule combat mobs already get, on the same field names.
5. **`move`'s equip-reset is guarded to items.** `applyMove` currently sets
   `equipped/worn = false` on any relocated object; moving an occupant between rooms would
   graft junk keys (Zod strips them at next parse, but the guard is two lines and keeps the
   tree clean). Only objects that HAVE those keys get them reset.
6. **Pass order:** model commands (with inline link/demote) → `applyDeaths` (extended) →
   `applyFlights` (new) → `applyLight` → `applySkillRanks`. Deaths before flights so the two
   markers can't both fire on one mob (status is one field; dead is processed first and wins the
   pathological case of a re-emitted stale mark).

Nothing else. No append-only guard on occupants, no disposition arithmetic, no trade validation
beyond what `move` already enforces (presence + qty — invariant 2 of §5, for free).

## 4. Shops — the `move` verb is the whole economy

A merchant is `role:'merchant'` + a non-empty tracked `inventory`. Trade is two relocations:

```
_.move('rooms.R02.occupants.korag_smith.inventory.iron_lantern', 'inventory');//bought
_.move('inventory.gold', 'rooms.R02.occupants.korag_smith.inventory', 12);//payment
```

Everything needed already exists: `resolvePath` walks record → array-by-id → field generically,
so the nested `occupants.<id>.inventory` path resolves today with zero resolver work; `move`'s
count arg handles partial gold stacks with conservation; **gold is already an `ItemSchema` stack**
(the chargen kits seed "10 gold" etc. as inventory items — confirmed in the preset builder), so
there is no currency field to add and none is added. Prices are MODEL-ADJUDICATED in fiction
(haggling, standing, scarcity) — the script checks only that what moves exists in sufficient
quantity, which is §5 invariant 2 doing its normal job. A refused sale, a theft, a gift are all
the same primitive with different narration. What is deliberately NOT built: price fields, buy/
sell rate tables, shop restocking, or a `value` on `ItemSchema` — an economy engine no other
system reads, the exact over-modeling the cartridges spec declined for mana.

The one genuine trade-integrity gain over pure prose: the STOCK is tracked. The model can't
forget what the smith sells or duplicate the lantern it sold — `Present:` renders the stock from
state every turn (§6), the same anti-drift move as everything else.

## 5. Sprites — the M7 lock rides the lifecycle (thin v1, mostly free)

Schema-side this is already paid for (§1: `tags`, `sprite`). Logic-side, one extension:
`resolveSprites(d, pack)` — already in the runtime apply path, already idempotent — additionally
iterates every room's occupants and locks a `sprite` onto any with `sprite == null`, scoring
`occupant.tags`, falling back to `bestiary[occupant.type].tags` when the occupant's own are
empty (the monster case), else the category-generic/null ladder as shipped. The pack vocabulary
already contains humanoid archetypes, so shopkeeper/NPC silhouettes work without pack changes;
richer NPC descriptors are pack CONTENT, not engine. Promotion back-fills the locked ref onto
the mob (occupant wins, §2), demotion writes it back — so one goblin has one face for its whole
life, which is the M7 property extended rather than a new system.

**Deferred (not v1):** actually DISPLAYING a non-engaged occupant in the viewport/panels. The
viewport currently shows the faced combat mob; showing "who is here" outside combat is a
display-layer decision (which occupant? a row of portraits?) best made with the mobile-shell
work. The lock being persisted now means that later work is pure rendering.

## 6. Rendering — model-facing always, player-facing lit-gated

- **`[CURRENT STATE]` gains a `Present:` line** (after `Here:`), model-facing and therefore NOT
  darkness-gated (the model adjudicates the lurker it knows about; the state block already shows
  contents in the dark). Terse grammar, ids first because the model must address them:
  `Present: korag_smith "Korag" (merchant, friendly; deep_dwarves +2 tolerated) [stock: iron
  lantern, rope x2, 40 gold], goblin_03 "scarred goblin" (monster, hostile, wounded 3/10)`.
  Engaged occupants (id in `combat.mobs`) are omitted — they render under `Combat:`, so no id
  appears twice (§2's renderer-side invariant). Merchant stock renders inline (it IS the shop's
  working memory); the faction label reuses `standingLabel` from cartridges.ts.
- **The footer gains a `Figures:` line** (after `Here:`), player-facing and therefore
  lit-gated exactly like contents (`Figures: you sense you are not alone` is deliberately NOT
  attempted v1 — darkness conceals, same rule as items; hearing-in-the-dark is adjudication).
  Names + the one flag a player acts on: `Figures: Korag (trades), a scarred goblin (hostile)`.
  Non-engaged only. Empty ⇒ no line (footer stays three lines in the common case).
- **The automap hover** (`roomTitle` in map.ts) appends non-engaged occupant names for visited
  rooms — one line of code, and it makes the map answer "where was that merchant" which is
  precisely the question fast-travel-by-click needs answered.
- **Sheet/display/cabinet panels: untouched** v1 (see §5 deferred).

## 7. The goals seam (kept light, per the locked order)

Occupants need to know nothing about goals. The seam runs the other way and is already
well-shaped: a goal's `text`/`source` freely reference occupant ids and names (provenance
strings); a promise TO someone is a goal recorded from play, not a field here. The single
forward-compatibility note for the goals v2 evaluator: an `Observable` variant like
`{ kind: 'occupant', id, present?: boolean }` (is this agent still alive/here) is the natural
addition once script-verified steps land — it needs exactly the id-stable, room-homed records
this spec creates, and nothing else. No goal field, no hook field, no dialogue-flag subsystem on
the occupant. Deferred detail belongs to the goals spec.

## 8. Preset teaching — one new section, terse, generated as always

Via `tools/build-phase2-preset.py` (a "Figures" block near the Room & Movement rules; anchors
chosen against the post-classes-merge text):

1. **Authoring:** persistent people and creatures live in `rooms.<id>.occupants`; author them
   sparingly at room creation (inside the room-add `_.assign`) or when a figure first becomes
   concrete (`_.insert('rooms.<id>.occupants', {id, name, role, disposition, ...})`). Passing
   scenery stays prose; only figures that can MATTER LATER get a record.
2. **Combat with a listed figure:** start it as normal, but the `combat.mobs` insert MUST reuse
   the occupant's id; the engine carries its wounds and look. When a figure leaves combat alive,
   `_.remove` it from combat — the engine returns it to the room. A NEW creature that flees and
   might matter later: mark `status:'fled'` instead of removing. `status:'dead'` stays the death
   mark; the engine handles the body and any tracked goods.
3. **Trade:** a merchant's stock is its tracked `inventory`; buying/selling is `_.move` between
   it and the player's, gold is an item stack, the price is yours to adjudicate in fiction.
4. **§16 tone line:** figures pursue their own ends; a merchant is a person with goods, not a
   service kiosk; nobody hands out missions or waits for the player to matter.

## 9. Modules, tests, sequence

**New:** `src/occupants.ts` (PURE helpers, mirrors cartridges.ts/sprites.ts placement:
`occupantById(d, id)`, `isEngaged(d, id)`, `presentOccupants(d, roomId)` (non-engaged filter),
`renderPresence(d)` (the `Present:` line) and `renderFigures(d)` (the footer line) — inject.ts
and footer.ts call these so presence grammar has one home); `tests/occupants.test.ts`.

**Touched:** `src/schema.ts` (`OccupantSchema` + `rooms.*.occupants`), `src/applier.ts`
(MUTABLE_ROOM_FIELDS entry; insert-link + locality guard + id-uniqueness guard; remove-demote
write-back; `applyDeaths` extension; `applyFlights`; the hp clamp; the `move` equip-reset
guard), `src/sprites.ts` (`resolveSprites` iterates occupants; occupant-tags fallback ladder),
`src/inject.ts` + `src/footer.ts` (one call each into occupants.ts), `src/map.ts` (`roomTitle`
occupant names), `tools/build-phase2-preset.py` (+ regenerated preset), `tests/schema.test.ts`,
`tests/applier.test.ts`, `tests/sprites.test.ts`, `tests/inject.test.ts`, `tests/footer.test.ts`,
`tests/map.test.ts`, `CLAUDE.md`, `DungeonState-Design.md` §15. **Untouched:** parser, store,
runtime, rewind, display/cabinet, cartridges/library.

**Test plan (written first):**

- *Schema* — new field defaults (`occupants: []` on old saves; a pre-occupants save parses
  unchanged); `OccupantSchema` fills defaults from a minimal `{id, name}`; nullable hp.
- *Lifecycle* — promotion: insert with occupant id in current room links (occupant hp/name/
  sprite win over the insert's values, overwrite logged); insert with occupant id in ANOTHER
  room blocked; insert with unknown id = plain ad-hoc mob (regression: today's behavior
  byte-identical); null-hp occupant takes the insert's hp. Demotion: `_.remove` on a linked
  mob writes hp/status/sprite back and the occupant persists; `_.remove` on an ad-hoc mob
  despawns (regression). Flight: `status:'fled'` on an ad-hoc mob creates a hostile occupant
  here (hp/type/sprite carried) and clears it from combat; idempotent on re-apply. Death:
  linked mob's death drops the corpse (regression), removes the occupant, and relocates its
  tracked inventory into contents with stack-merging; empty-inventory occupant leaves an empty
  corpse (lazy-reveal regression); promote-and-kill in one block composes.
- *Invariants* — occupants mutable (set on disposition/notes/status applies; old-value desync
  fires on a fudge); duplicate-id inserts blocked (both arrays); hp clamp both bounds; occupant
  `_.move` between rooms carries state and grafts no equip keys; removal of an occupant with
  stock is legal.
- *Shops* — the two-move buy/sell round-trip conserves both sides incl. partial gold counts;
  insufficient gold/stock blocks (existing invariant, proven on the nested path).
- *Sprites* — occupant with tags locks a ref; empty tags falls back to bestiary via `type`;
  locked ref survives promote → demote round-trip; idempotency.
- *Rendering* — `Present:` shows ids/roles/dispositions/stock + faction label, omits engaged
  ids, omits the line when empty; footer `Figures:` lit-gated, non-engaged only; no id renders
  in two sections at once on an engaged turn; map hover names occupants on visited rooms only.
- *Rewind (regression)* — a promote turn snapshotted, then restored, yields consistent arrays
  (no orphaned mob, no doubled agent) — should be free, prove it anyway.

**Sequence:** schema (+tests) → applier lifecycle + guards (+tests, the bulk) → occupants.ts
renderers (+tests) → inject/footer/map touches (+tests) → sprites extension (+tests) → preset
generator + regen → docs → `HANDOVER-occupants-livetest.md`.

## 10. Deferred, with recommendations

- **Occupant display in viewport/panels** — the sprite lock is persisted now; when the
  mobile-shell/display work wants "who is here" portraits, it is pure rendering. Recommend
  designing it with the mobile shell, where screen space decides the shape.
- **Hearing in the dark** — a lit-gate exception (`Figures:` hinting at presence without
  identity). Cheap, flavorful; wants a stealth-consistency think (thief cartridge) first.
- **Disposition ← faction derivation** — v1 renders both and lets the model reconcile. If live
  play shows drift (friendly occupant of a hostile faction never cooling), a derived "effective
  stance" label in `Present:` is a pure-renderer change, not schema.
- **Wandering/schedules/respawn** — script-owned occupant movement between turns (ecology).
  Genuinely new engine (a per-turn world pass); do not build until fast travel + goals create
  the play pattern that demands a living backdrop. Fast travel's hazard scan was deliberately
  specced against STATIC occupants (see that spec's deferred list) so these compose later.
- **Death outside combat, first-class** — v1 routes it through promote-and-mark (§2). If live
  play shows the model killing sleepers via bare occupant removal instead (losing the corpse),
  add a `status:'dead'` handler on OCCUPANTS to `applyDeaths` — a five-line extension, same
  pattern; gate on evidence.
- **The room-add duplicate-id hole** (§3.2) — close it only if a live duplicate actually
  occurs; the fix is a guard walk into `_.assign` payloads on room paths.
- **`{kind:'occupant'}` goal observable** — belongs to the goals v2 pass (§7); note only.
