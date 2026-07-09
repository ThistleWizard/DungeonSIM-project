/**
 * schema.ts — DungeonState chat-scope state tree (milestone M1).
 *
 * Refined from the design handoff draft (dungeon-schema.zod.ts). See
 * DungeonState-Design.md §5 and §10.
 *
 * NOTE on `z`: Tavern Helper exposes `z` as an auto-imported global at runtime.
 * For a buildable + unit-testable project we import zod explicitly here; this
 * works identically in the ST iframe (the global just shadows an unused import)
 * and in Vitest.
 */
import { z } from 'zod';

// ---------- leaf shapes ----------

export const SkillSchema = z.object({
  rank: z.number().int().min(0).max(5).default(0),
  marks: z.number().int().min(0).default(0),
  marks_needed: z.number().int().min(1).default(3), // script recomputes = 3 + 2*rank
});

export const ConditionSchema = z.object({
  name: z.string(),
  ticks: z.number().int().nullable(), // null = until-cured
});

// A spell the character KNOWS (§13 class cartridges). Only knowledge is tracked — casting
// cost/effects are adjudicated through the existing engines (action resolution, conditions,
// the light economy). The injected class cartridge renders this list; learning a spell is a
// plain `_.insert('player.spells', {...})`. This is also the schema home that later unblocks
// a /spellbook renderer. Additive + defaulted: pre-cartridge saves read back `[]`.
export const SpellSchema = z.object({
  id: z.string(), // stable snake_case id, e.g. "light"
  name: z.string(),
  circle: z.number().int().min(1).default(1), // 1..3 in play; higher = harder + uglier miscasts
  notes: z.string().default(''),
});

// Faction standing bounds (§13 region cartridges). Standing is a signed integer the applier
// clamps so the cartridge rules-text can speak in stable threshold words (hostile/wary/
// neutral/tolerated/trusted — see standingLabel in cartridges.ts).
export const FACTION_MIN = -5;
export const FACTION_MAX = 5;

// A world OBJECT. The SAME shape lives in `player.inventory` (carried) and in a room's
// `contents` (on the floor) — "drop"/"pick up" is just moving the object between those two
// arrays (see the `move` command), so its state (lit torch, charged wand, equipped blade)
// rides along. `kind` distinguishes a portable item from a fixture/corpse/trap.
export const ItemSchema = z.object({
  id: z.string(), // stable snake_case id, e.g. "rusty_key", "torch_1"
  name: z.string(),
  qty: z.number().int().min(1).default(1),
  kind: z.enum(['item', 'corpse', 'feature', 'trap']).default('item'),
  equipped: z.boolean().default(false),
  worn: z.boolean().default(false),
  notes: z.string().default(''),
  charges: z.number().int().nullable().default(null),
  // Light-source burn state (script-owned). `fuel` = ticks of burn left; null = not a light
  // source. `lit` = currently burning. The applier ticks fuel down each turn and derives the
  // top-level `light` block from whatever is lit in the player's pack or current room — the
  // model never writes ticks or `light`, only flips `lit` and moves the torch around.
  fuel: z.number().int().min(0).nullable().default(null),
  lit: z.boolean().default(false),
  seed: z.number().int().nullable().default(null), // sprite seed (M7), = hash(id)
});

// Back-compat aliases: the carried-vs-floor distinction is positional, not structural.
export const InventoryItemSchema = ItemSchema;
export const RoomContentSchema = ItemSchema;

// An exit edge. `to` is a room id, or null for an UNDISCOVERED way out (a passage you can
// see but haven't gone through — its destination room doesn't exist yet). `state` is mutable;
// `to` is write-once (null→id on discovery, never id→different-id); `type` is topology-locked.
export const ExitSchema = z.object({
  to: z.string().nullable().default(null), // room id e.g. "R02", or null = unexplored
  type: z.enum([
    'open',
    'archway',
    'door',
    'portcullis',
    'stairs_up',
    'stairs_down',
    'ladder',
    'hole',
    'crawlspace',
    'secret',
  ]),
  state: z.enum(['open', 'closed', 'locked', 'barred', 'hidden', 'broken']).default('open'),

  // How this link relates to space, for layout (M6, §spec A1). The INTERIOR WIRING,
  // independent of `type` (the fiction): a `type:'archway'` may be `category:'portal'`,
  // a ritual circle that's secretly a trapdoor is `category:'vertical'`. Defaults to
  // 'spatial' so every existing exit grid-walks exactly as before.
  //   spatial  — the eight compass directions; grid-walked into cells.
  //   vertical — up/down between depths (stairs/ladder/hole); a depth-marker, never positioned.
  //   portal   — non-spatial teleport (ritual circle, arch); a named marker, never positioned.
  category: z.enum(['spatial', 'vertical', 'portal']).default('spatial'),

  // The TRUE access requirement (model-authoritative; used to adjudicate attempts).
  // 'none' = freely openable. The others are obstacle SEEDS; overcoming them is the
  // deferred action-resolution layer, not coded here (§spec A2, Deferred).
  lock: z.enum(['none', 'key', 'pickable', 'magical', 'barred', 'sealed']).default('none'),
  // Has the player DISCOVERED this exit's lock nature? Binary for now (one interaction
  // reveals the full lock type). The renderer shows lock styling only when true.
  lock_revealed: z.boolean().default(false),
});

// `effects` reserved for the post-M3 TTRPG depth layer (design §13). Harmless now.
export const RoomEffectSchema = z.object({
  name: z.string(),
  ticks: z.number().int().nullable(),
});

// A persistent AGENT living in a room — an NPC, a merchant, a latent/fled monster. Distinct
// from `contents` (inert floor OBJECTS) because an agent has a stance toward the player, can
// enter combat, and can own things; folding it into `contents` would poison every inert-object
// consumer (light scan, stack merge, corpse pass, `Here:`) with agent branches. See occupants
// spec §1. The `id` is GLOBALLY unique and SHARED across the lifecycle: the same string names
// the agent as an occupant, as a `combat.mobs` entry while engaged (engagement is DERIVED — id
// present in both arrays), and (suffixed `_corpse`) as a body. hp is nullable (null = never
// fought, unset until it matters) and named to match CombatMobSchema so promote/demote is a
// field-copy. Additive + defaulted: old saves read back rooms with `occupants: []`.
export const OccupantSchema = z.object({
  id: z.string(), // globally-unique instance id, e.g. "korag_smith", "goblin_03"
  name: z.string(),
  role: z.enum(['monster', 'npc', 'merchant']).default('npc'), // 'merchant' = trade grammar applies
  disposition: z.enum(['hostile', 'neutral', 'friendly']).default('neutral'), // personal stance
  type: z.string().default(''), // bestiary key when one applies ('' = none; NPCs usually none)
  faction: z.string().default(''), // root `factions` key ('' = unaffiliated) — tribal stance bridge
  hp_cur: z.number().int().nullable().default(null), // null = never mattered yet
  hp_max: z.number().int().nullable().default(null),
  status: z.string().default(''), // 'wounded', 'sleeping', 'fled here', ...
  inventory: z.array(ItemSchema).default([]), // TRACKED goods (merchant stock, carried keys)
  tags: z.array(z.string()).default([]), // M7 sprite vocab (falls back to bestiary tags via `type`)
  sprite: z.string().nullable().default(null), // locked sprite ref — carried across the lifecycle
  notes: z.string().default(''), // one-line adjudication memory ('owes you a favor')
});

export const RoomSchema = z.object({
  id: z.string(), // "R03" — immutable once created
  name: z.string(),
  // Dungeon level this room sits on (M6 §spec B1). The model already tracks meta.depth;
  // stamp each room's depth at creation so the automap can filter to the current level.
  // Defaulted to 1 so existing saved rooms remain valid.
  depth: z.number().int().min(1).default(1),
  descr: z.string().default(''),
  exits: z.record(z.string(), ExitSchema).default({}), // keyed by direction
  contents: z.array(ItemSchema).default([]), // floor objects: items, corpses, features, traps

  // Natural, self-sustaining illumination of the room ITSELF — a shaft of daylight, lava glow,
  // luminous fungus, a perpetual flame on a desecrated altar. A non-empty string DESCRIBES that
  // source and lights the room with no torch and no fuel cost; '' (default) = an ordinary dark
  // room. The script's light derivation treats an ambient room as lit (the string becomes the
  // `Light:` source, with no ticks). Additive + defaulted, so existing saved rooms read back as
  // ordinary dark rooms.
  ambient_light: z.string().default(''),

  // Region stamp (§13 cartridge trigger). A non-empty id (e.g. 'dwarven_mines') marks this room
  // as part of an authored region; the matching region cartridge's rules inject while the player
  // stands here. Set at room creation via the room-add `_.assign` (like ambient_light/depth) —
  // deliberately NOT in the mutable-room-fields whitelist, so append-only discipline holds.
  // '' (default) = no region; existing saved rooms read back unstamped.
  region: z.string().default(''),

  // Persistent AGENTS in this room (NPCs, merchants, latent/fled monsters) — see OccupantSchema.
  // Its OWN array, never overloaded onto `contents`. Mutable (disposition/wounds/stock/notes
  // shift), joins MUTABLE_ROOM_FIELDS in the applier. Additive + defaulted: old saves read `[]`.
  occupants: z.array(OccupantSchema).default([]),

  effects: z.array(RoomEffectSchema).default([]),
  visited: z.boolean().default(true),
});

export const BestiaryEntrySchema = z.object({
  sprite_fragment: z.string(), // canonical 8-15 word visual, written ONCE
  hp_base: z.number().int().min(1),
  defense: z.number().int().min(1),
  seed: z.number().int().nullable().default(null), // sprite seed (M7, gen path)
  // Controlled-vocab descriptors the model emits once per TYPE (M7). The pure resolver scores
  // these against the sprite pack to choose each mob's sprite. Selection criteria live at the
  // TYPE level; the resolved sprite locks per-INSTANCE on CombatMobSchema.sprite. Additive +
  // defaulted: pre-M7 saves read back as `[]` and resolve to a category-generic silhouette.
  tags: z.array(z.string()).default([]),
});

export const CombatMobSchema = z.object({
  id: z.string(), // instance id, e.g. "drowned_02"
  type: z.string(), // bestiary key, e.g. "drowned"
  name: z.string(),
  hp_cur: z.number().int(),
  hp_max: z.number().int().min(1),
  status: z.string().default(''), // "bloodied", "prone", ...
  pos: z.enum(['near', 'far']).default('near'),
  // Per-INSTANCE resolved sprite ref (M7), an opaque scheme-prefixed string the resolver locks
  // once: 'pack:goblin_01' (a concrete pack sprite) / 'gen:goblin' (gen-fallback, deferred) /
  // null = not yet resolved. hash(id) ties-break among equally-good pack candidates, so two
  // same-type mobs can differ yet each stays stable across turns + rewind. The viewport reads
  // this; it never re-resolves a locked mob. Additive + defaulted (pre-M7 saves read null).
  sprite: z.string().nullable().default(null),
});

export const QuestSchema = z.object({
  id: z.string(),
  text: z.string(),
  done: z.boolean().default(false),
});

// ---------- the root ----------

// The current state-tree schema version, as a string (housekeeping §2). Written into
// every dungeon (meta.schema_version) so a save self-describes; the migration ladder in
// migrate.ts is keyed off it. Bump this ONLY when appending a ladder step — additive,
// defaulted schema changes need neither a migration nor a version bump. See migrate.ts.
export const SCHEMA_VERSION = '2.0' as const;

export const DungeonSchema = z.object({
  // `.prefault({})` (not `.default`) so the nested field defaults materialise when
  // seeding from `{}` — `.default` is post-parse and would return a bare `{}`.
  meta: z
    .object({
      turn: z.number().int().min(0).default(0),
      depth: z.number().int().min(1).default(1),
      schema_version: z.string().default(SCHEMA_VERSION),
      seed: z
        .number()
        .int()
        .default(() => Math.floor(Math.random() * 2 ** 31)),
    })
    .prefault({}),

  light: z
    .object({
      source: z.string(),
      // ticks of burn left for a consumable source; null = a fuel-less source (ambient room
      // light), which never counts down.
      ticks_remaining: z.number().int().min(0).nullable(),
    })
    .nullable()
    .default(null),

  player: z
    .object({
      name: z.string().default('Adventurer'),
      class: z.string().default('Wanderer'),
      level: z.number().int().min(1).default(1),
      hp: z
        .object({
          cur: z.number().int().default(10),
          max: z.number().int().min(1).default(10),
        })
        .prefault({}),
      defense: z.number().int().min(1).default(10),
      stats: z
        .object({
          str: z.number().int().default(10),
          dex: z.number().int().default(10),
          con: z.number().int().default(10),
          int: z.number().int().default(10),
          wis: z.number().int().default(10),
          cha: z.number().int().default(10),
        })
        .prefault({}),
      skills: z.record(z.string(), SkillSchema).default({}),
      conditions: z.array(ConditionSchema).default([]),
      // Spells KNOWN (§13 class cartridges). Empty for non-casters and pre-cartridge saves.
      spells: z.array(SpellSchema).default([]),
      // Precepts a faith-bound class (Cleric) must maintain — short tenet strings, seeded at
      // chargen via plain `_.insert('player.precepts', '<tenet>')` and rendered every turn by
      // the class cartridge (showPrecepts). Additive + defaulted: old saves read back `[]`.
      precepts: z.array(z.string()).default([]),
      location: z.string().default('R01'),
    })
    .prefault({}),

  inventory: z.array(InventoryItemSchema).default([]),
  quest: z.array(QuestSchema).default([]),

  // THE MAP GRAPH. Append-on-discovery. Keyed by room id.
  rooms: z.record(z.string(), RoomSchema).default({}),

  // Canonical mob types: visual fragment + base stats. Append-only.
  bestiary: z.record(z.string(), BestiaryEntrySchema).default({}),

  // Faction standing (§13 region cartridges): faction id -> signed integer, clamped by the
  // applier to [FACTION_MIN, FACTION_MAX]. Root-level (not per-region) because factions can
  // outlive a region — the dwarves remember you above ground. `_.add('factions.<id>', ±1)`
  // starting from a missing key initialises at 0 (the applier's numeric-add semantics), so
  // there is no seeding step for the model to forget. Additive + defaulted: `{}` on old saves.
  factions: z.record(z.string(), z.number().int()).default({}),

  combat: z
    .object({
      active: z.boolean().default(false),
      mobs: z.array(CombatMobSchema).default([]),
    })
    .prefault({}),

  // Per-turn human-readable change list. Cleared at the start of each turn.
  delta_log: z.array(z.string()).default([]),
});

export type Dungeon = z.infer<typeof DungeonSchema>;
export type Room = z.infer<typeof RoomSchema>;
export type Exit = z.infer<typeof ExitSchema>;
export type Item = z.infer<typeof ItemSchema>;
export type InventoryItem = Item;
export type Spell = z.infer<typeof SpellSchema>;
export type CombatMob = z.infer<typeof CombatMobSchema>;
export type Occupant = z.infer<typeof OccupantSchema>;

/**
 * The single chat-scope key everything is namespaced under, so DungeonState
 * never collides with other extensions' chat variables. Mutation-command paths
 * are relative to this (the applier prepends it). See design §5.
 */
export const ROOT_KEY = 'dungeon' as const;

/**
 * Produce a fully-defaulted, valid Dungeon tree. Use as the seed at chargen
 * (M1) before layering the completed character sheet and first room on top.
 */
export function emptyDungeon(): Dungeon {
  return DungeonSchema.parse({});
}
