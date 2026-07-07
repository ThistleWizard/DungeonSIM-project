/**
 * applier.ts — apply mutation Commands to the dungeon tree, enforcing the §5
 * invariants (milestone M3). This is the milestone that kills drift.
 *
 * `applyCommands` is a PURE function: it deep-clones its input and never touches
 * SillyTavern, so it is fully unit-testable. Runtime wiring (read/write chat-scope
 * variables) lives in store.ts behind an injectable interface.
 *
 * Invariants enforced (design §5):
 *   1. Topology lock on rooms.*.exits.*  (+ reciprocal edge auto-write)
 *   2. Inventory legality (remove/decrement only what's present)
 *   3. Numeric bounds (hp.cur clamped to [0, max])
 *   4. Old-value confirmation (set's claimed old value vs stored → desync flag)
 *   5. Append-only rooms / bestiary (immutable except whitelisted subfields)
 *
 * On any failed invariant: do not apply, push a `[BLOCKED] …` note to delta_log,
 * call the injected logger. Never throw, never corrupt the tree.
 */
import _ from 'lodash';
import {
  FACTION_MAX,
  FACTION_MIN,
  ItemSchema,
  OccupantSchema,
  RoomSchema,
  type Dungeon,
  type Item,
  type Occupant,
} from './schema.js';
import type { Command } from './types.js';

export interface ApplyOptions {
  /** Logger for blocked/desync notes (default no-op; pass console.warn in runtime). */
  warn?: (msg: string) => void;
  /** Clear delta_log at the start of the turn before applying (default true). */
  clearDeltaLog?: boolean;
}

export interface BlockedEntry {
  cmd: Command;
  reason: string;
}
export interface DesyncEntry {
  cmd: Command;
  stored: unknown;
  claimed: unknown;
}

export interface ApplyResult {
  /** New state (input is never mutated). */
  dungeon: Dungeon;
  /** Per-turn human-readable change list (same array as dungeon.delta_log). */
  delta_log: string[];
  blocked: BlockedEntry[];
  desync: DesyncEntry[];
}

// north/south etc. opposites for reciprocal exit auto-write (invariant 1).
const OPPOSITE: Record<string, string> = {
  north: 'south',
  south: 'north',
  east: 'west',
  west: 'east',
  up: 'down',
  down: 'up',
  northeast: 'southwest',
  southwest: 'northeast',
  northwest: 'southeast',
  southeast: 'northwest',
  ne: 'sw',
  sw: 'ne',
  nw: 'se',
  se: 'nw',
};

// Stairs/ladders flip when seen from the far side; everything else mirrors as-is.
const MIRROR_TYPE: Record<string, string> = {
  stairs_up: 'stairs_down',
  stairs_down: 'stairs_up',
};

// Subfields of an EXISTING room that may be mutated (invariant 5). `occupants` joins the set
// because mutability is the point of the structure (disposition/wounds/stock/notes shift) — the
// old-value check on `set` is the honesty mechanism, and rewind is indifferent (whole-tree snaps).
const MUTABLE_ROOM_FIELDS = new Set(['contents', 'visited', 'effects', 'occupants']);

interface Reciprocal {
  path: string[];
  value: unknown; // an exit object (create) or a bare room-id string (link an existing stub's `to`)
}
interface DepthStamp {
  path: string[];
  value: number;
}
interface Guard {
  allowed: boolean;
  reason?: string;
  reciprocal?: Reciprocal;
  depthStamp?: DepthStamp;
}

interface Ctx {
  log: (msg: string) => void;
  block: (cmd: Command, reason: string) => void;
  desync: (cmd: Command, stored: unknown, claimed: unknown) => void;
}

function fmt(v: unknown): string {
  if (typeof v === 'string') return JSON.stringify(v);
  let s: string;
  try {
    s = JSON.stringify(v) ?? String(v);
  } catch {
    return String(v);
  }
  return s.length > 60 ? `${s.slice(0, 57)}...` : s;
}

const reasonSuffix = (cmd: Command) => (cmd.reason ? ` (${cmd.reason})` : '');

// ---------- invariant guards ----------

/**
 * The reciprocal edge for a discovered/added exit (invariant 1). Three cases:
 *  - the target has NO opposite exit yet → create the full mirrored edge;
 *  - the target HAS an opposite exit that is an unlinked STUB (`to:null`) → link just its `to`
 *    (the model authored a back-way stub and left the destination for us — the case that silently
 *    HALF-linked the graph before this fix: R04 had a `west` stub, so the old "skip if opp exists"
 *    guard never wrote the back-link);
 *  - the target's opposite already points somewhere → leave it (topology lock, never clobber).
 * `undefined` when there is nothing to write (non-cardinal dir, or target not created yet).
 */
function reciprocalFor(
  d: Dungeon,
  roomId: string,
  dir: string,
  newTo: string | undefined,
  exitType: string | undefined,
  exitState: unknown,
): Reciprocal | undefined {
  if (!newTo) return undefined;
  const opp = OPPOSITE[String(dir).toLowerCase()];
  if (!opp) return undefined; // non-cardinal direction: no automatic reciprocal
  if (!_.has(d, ['rooms', newTo])) return undefined; // target room not discovered yet — skip
  const oppExit = _.get(d, ['rooms', newTo, 'exits', opp]) as Record<string, unknown> | undefined;
  if (oppExit === undefined) {
    return {
      path: ['rooms', newTo, 'exits', opp],
      value: { to: roomId, type: MIRROR_TYPE[String(exitType)] ?? exitType, state: exitState ?? 'open' },
    };
  }
  if (oppExit.to == null) {
    // Link the existing unlinked stub without clobbering its authored type/state.
    return { path: ['rooms', newTo, 'exits', opp, 'to'], value: roomId };
  }
  return undefined; // already linked — topology lock
}

/**
 * The depth the freshly-discovered room `newTo` should sit on, derived from the SOURCE room and
 * the exit's interior WIRING (occupants layer / M6 §spec B1): a `spatial` link stays on the same
 * floor; a `vertical` link steps one floor (`up` in the fiction → −1, else +1); a `portal` crosses
 * arbitrary depths so we don't infer. Clamped to ≥1 (the schema floor). `undefined` = nothing to
 * stamp (no target, portal, unknown source depth, or the target is already correct). The SCRIPT
 * owns depth — the model tracks `meta.depth` but forgets per-room depth, and a room made by a
 * partial `_.assign` otherwise defaults to 1 and drops off the wrong floor of the automap.
 */
function computeDepthStamp(
  d: Dungeon,
  sourceRoomId: string,
  exit: Record<string, unknown> | undefined,
  newTo: string | undefined,
): DepthStamp | undefined {
  if (!newTo || !_.has(d, ['rooms', newTo])) return undefined;
  const category = (exit?.category as string) ?? 'spatial';
  if (category === 'portal') return undefined;
  const srcDepth = _.get(d, ['rooms', sourceRoomId, 'depth']);
  if (typeof srcDepth !== 'number') return undefined;
  let value = srcDepth;
  if (category === 'vertical') {
    const up = /up/.test(String(exit?.type ?? '')); // same fiction signal the automap uses (map.ts)
    value = Math.max(1, srcDepth + (up ? -1 : 1));
  }
  if (_.get(d, ['rooms', newTo, 'depth']) === value) return undefined; // already correct — no-op
  return { path: ['rooms', newTo, 'depth'], value };
}

function guardExits(d: Dungeon, seg: string[], value: unknown, op: 'write' | 'unset'): Guard {
  const roomId = seg[1];
  const dir = seg[3];
  const dirExists = _.has(d, ['rooms', roomId, 'exits', dir]);
  if (op === 'unset') {
    return { allowed: false, reason: `exit '${dir}' cannot be deleted (topology lock)` };
  }
  if (seg.length === 4) {
    // setting the whole exit object
    if (dirExists) {
      return { allowed: false, reason: `exit '${dir}' already exists; cannot redirect/replace (topology lock)` };
    }
    const v = _.isPlainObject(value) ? (value as Record<string, unknown>) : {};
    const to = typeof v.to === 'string' ? v.to : undefined;
    return {
      allowed: true,
      reciprocal: reciprocalFor(d, roomId, dir, to, v.type as string | undefined, v.state),
      depthStamp: computeDepthStamp(d, roomId, v, to),
    };
  }
  // a subfield of the exit
  if (!dirExists) {
    return { allowed: false, reason: `exit '${dir}' does not exist; add the whole exit first` };
  }
  if (seg[4] === 'state') return { allowed: true };
  if (seg[4] === 'to') {
    // `to` is write-once: null → room id (DISCOVERY) is allowed and auto-writes the reciprocal +
    // stamps the target's depth; id → different-id (REDIRECT) stays topology-locked.
    const exit = _.get(d, ['rooms', roomId, 'exits', dir]) as Record<string, unknown> | undefined;
    const cur = exit?.to;
    if (cur != null) {
      return { allowed: false, reason: `exit '${dir}' already leads to ${cur}; cannot redirect (topology lock)` };
    }
    const newTo = typeof value === 'string' ? value : undefined;
    return {
      allowed: true,
      reciprocal: reciprocalFor(d, roomId, dir, newTo, exit?.type as string | undefined, exit?.state),
      depthStamp: computeDepthStamp(d, roomId, exit, newTo),
    };
  }
  return { allowed: false, reason: `exits.${dir}.${seg[4]} is topology-locked` };
}

function guardRooms(d: Dungeon, seg: string[], value: unknown, op: 'write' | 'unset'): Guard {
  const roomId = seg[1];
  if (roomId === undefined) return { allowed: true };
  const roomExists = _.has(d, ['rooms', roomId]);
  if (seg.length === 2) {
    if (op === 'unset') return { allowed: false, reason: `room '${roomId}' cannot be deleted (append-only)` };
    if (roomExists) return { allowed: false, reason: `room '${roomId}' already exists (append-only)` };
    return { allowed: true };
  }
  const field = seg[2];
  if (field === 'exits') return guardExits(d, seg, value, op);
  if (!roomExists) return { allowed: true }; // building a brand-new room incrementally
  if (MUTABLE_ROOM_FIELDS.has(field)) return { allowed: true };
  return { allowed: false, reason: `rooms.${roomId}.${field} is immutable (append-only room)` };
}

function guardBestiary(d: Dungeon, seg: string[], op: 'write' | 'unset'): Guard {
  const key = seg[1];
  if (key === undefined) return { allowed: true };
  const exists = _.has(d, ['bestiary', key]);
  if (seg.length === 2) {
    if (op === 'unset') return { allowed: false, reason: `bestiary '${key}' cannot be deleted (append-only)` };
    if (exists) return { allowed: false, reason: `bestiary '${key}' already exists (append-only)` };
    return { allowed: true };
  }
  if (exists) return { allowed: false, reason: `bestiary.${key} is immutable (append-only)` };
  return { allowed: true };
}

function guardWrite(d: Dungeon, seg: (string | number)[], value: unknown, op: 'write' | 'unset'): Guard {
  // rooms/bestiary paths are record-keyed (no array segments) → seg is all strings there.
  if (seg[0] === 'rooms') return guardRooms(d, seg as string[], value, op);
  if (seg[0] === 'bestiary') return guardBestiary(d, seg as string[], op);
  return { allowed: true };
}

/** Clamp known bounded numeric fields (invariant 3). Non-numbers pass through. */
function clampForPath(d: Dungeon, seg: (string | number)[], value: unknown): unknown {
  if (typeof value !== 'number') return value;
  if (seg[0] === 'player' && seg[1] === 'hp' && seg[2] === 'cur') {
    const max = _.get(d, ['player', 'hp', 'max'], Number.POSITIVE_INFINITY) as number;
    return _.clamp(value, 0, max);
  }
  if (seg[0] === 'combat' && seg[1] === 'mobs' && seg[3] === 'hp_cur') {
    const max = _.get(d, ['combat', 'mobs', seg[2], 'hp_max'], Number.POSITIVE_INFINITY) as number;
    return _.clamp(value, 0, max);
  }
  // Occupant hp — same rule as combat mobs, on the same field names (only when hp_max is numeric;
  // a never-fought occupant has null bounds and passes through).
  if (seg[0] === 'rooms' && seg[2] === 'occupants' && seg[4] === 'hp_cur') {
    const max = _.get(d, ['rooms', seg[1], 'occupants', seg[3], 'hp_max']);
    if (typeof max === 'number') return _.clamp(value, 0, max);
    return value;
  }
  // Faction standing (§13 cartridges): bounded so the cartridge rules-text's threshold words
  // stay meaningful — an eager model +1'ing repeatedly can't inflate regard past the scale.
  if (seg[0] === 'factions' && seg.length === 2) {
    return _.clamp(value, FACTION_MIN, FACTION_MAX);
  }
  return value;
}

/**
 * Resolve a mutation path against the LIVE tree, turning id-keyed ARRAY segments into
 * concrete indices so the model can address an array element (inventory item, combat mob,
 * condition, quest, room content) by its `id` (or `name`, for conditions):
 *   `inventory.torch.equipped`  -> ['inventory', 2, 'equipped']
 *   `combat.mobs.drowned_01.hp_cur` -> ['combat', 'mobs', 0, 'hp_cur']
 * Object/record segments pass through unchanged, so `rooms.R05.exits.north` is untouched and
 * the §5 guards (which key off record paths) keep working. Returns null when an id segment
 * lands on an array with no matching element — the verb then blocks with a clear note instead
 * of corrupting the tree (which is what an unresolved `inventory[id:torch].qty` guess did).
 */
function resolvePath(d: Dungeon, path: string): (string | number)[] | null {
  let segs: string[];
  try {
    segs = _.toPath(path);
  } catch {
    return null;
  }
  const concrete: (string | number)[] = [];
  let node: unknown = d;
  for (const seg of segs) {
    if (Array.isArray(node)) {
      const asIndex = Number(seg);
      if (Number.isInteger(asIndex) && String(asIndex) === seg) {
        concrete.push(asIndex);
        node = node[asIndex];
      } else {
        const idx = node.findIndex(
          el => _.isObject(el) && ((el as { id?: unknown }).id === seg || (el as { name?: unknown }).name === seg),
        );
        if (idx === -1) return null; // id/name not present in this array
        concrete.push(idx);
        node = node[idx];
      }
    } else {
      concrete.push(seg);
      node = node == null ? undefined : (node as Record<string, unknown>)[seg];
    }
  }
  return concrete;
}

function applyReciprocal(d: Dungeon, recip: Reciprocal, ctx: Ctx): void {
  _.set(d, recip.path, recip.value);
  ctx.log(`${recip.path.join('.')}: auto-linked -> ${fmt(recip.value)}`);
}

// Script-authoritative depth stamp on room discovery (bypasses the append-only guard, exactly like
// applyReciprocal — the model can't write `depth`, the SCRIPT derives it from the topology).
function applyDepthStamp(d: Dungeon, stamp: DepthStamp, ctx: Ctx): void {
  _.set(d, stamp.path, stamp.value);
  ctx.log(`${stamp.path.join('.')}: depth stamped -> ${stamp.value}`);
}

// ---------- occupants: lifecycle helpers (persistent agents ↔ combat mobs ↔ corpses) ----------

const isCombatMobsPath = (seg: (string | number)[]): boolean =>
  seg.length === 2 && seg[0] === 'combat' && seg[1] === 'mobs';
const isOccupantsPath = (seg: (string | number)[]): boolean =>
  seg.length === 3 && seg[0] === 'rooms' && seg[2] === 'occupants';

/** Find an occupant by id across every room. Identity across the lifecycle is one id in two
 *  arrays, not a mapping table — so a bare-id scan is the whole lookup. */
function findOccupant(d: Dungeon, id: string): { roomId: string; idx: number; occ: Occupant } | null {
  for (const [roomId, room] of Object.entries(d.rooms ?? {})) {
    const arr = room?.occupants;
    if (Array.isArray(arr)) {
      const idx = arr.findIndex(o => o && o.id === id);
      if (idx !== -1) return { roomId, idx, occ: arr[idx] };
    }
  }
  return null;
}

const inCombat = (d: Dungeon, id: string): boolean =>
  Array.isArray(d.combat?.mobs) && d.combat.mobs.some(m => m && m.id === id);

type InsertDisposition =
  | { kind: 'plain' }
  | { kind: 'block'; reason: string }
  | { kind: 'promote'; occ: Occupant };

/**
 * Decide what an `_.insert` into an agent array means (occupants spec §2/§3). Only two array
 * targets are agent arrays; everything else is a plain push.
 * - into `occupants`: the id must be GLOBALLY unique — a dup in any room's occupants or in combat
 *   is blocked (dup ids break id-keyed addressing + lifecycle linking).
 * - into `combat.mobs`: a dup mob id is blocked; an id that is a listed occupant in the player's
 *   CURRENT room is PROMOTION (link it, occupant state wins); an occupant elsewhere is blocked
 *   (the one shape where the shared-id representation would genuinely double-exist); an unknown id
 *   is a plain ad-hoc mob (today's behavior, byte-identical).
 */
function occupantInsertDisposition(d: Dungeon, seg: (string | number)[], value: unknown): InsertDisposition {
  const id = _.isObject(value) ? (value as { id?: unknown }).id : undefined;
  if (typeof id !== 'string' || id === '') return { kind: 'plain' };
  const occ = findOccupant(d, id);
  if (isOccupantsPath(seg)) {
    if (occ || inCombat(d, id)) return { kind: 'block', reason: `occupant id '${id}' already exists (duplicate)` };
    return { kind: 'plain' };
  }
  if (isCombatMobsPath(seg)) {
    if (inCombat(d, id)) return { kind: 'block', reason: `mob id '${id}' already in combat (duplicate)` };
    if (occ) {
      if (occ.roomId !== d.player?.location) {
        return { kind: 'block', reason: `figure '${id}' is elsewhere (${occ.roomId}); move it to the current room first` };
      }
      return { kind: 'promote', occ: occ.occ };
    }
  }
  return { kind: 'plain' };
}

/**
 * PROMOTION link: the just-pushed mob adopts the occupant's authoritative state. Occupant values
 * WIN over the model's insert — wound persistence as an anti-drift invariant (the goblin left at
 * 3/10 re-engages at 3/10 no matter what the model re-rolled) — for hp (when non-null), name,
 * type (when non-''), and the locked sprite (when non-null). Null occupant hp keeps the model's
 * values (first blood defines the sheet). Overwrites are logged so a model-vs-stored mismatch is
 * visible, never silent.
 */
function linkPromotion(mob: Record<string, unknown>, occ: Occupant, ctx: Ctx): void {
  const over: string[] = [];
  const win = (field: string, val: unknown) => {
    if (!_.isEqual(mob[field], val)) over.push(field);
    mob[field] = val;
  };
  if (occ.hp_cur !== null) win('hp_cur', occ.hp_cur);
  if (occ.hp_max !== null) win('hp_max', occ.hp_max);
  win('name', occ.name);
  if (occ.type !== '') win('type', occ.type);
  if (occ.sprite !== null) win('sprite', occ.sprite);
  ctx.log(`${occ.id} engaged (promoted from occupants)${over.length ? ` — occupant state won, overwrote ${over.join(',')}` : ''}`);
}

/**
 * DEMOTION write-back, folded into `remove` so the safe path is the only path: when a LINKED mob
 * (one with a home occupant in the current room) leaves combat ALIVE, copy its wounds/status/sprite
 * back onto the occupant BEFORE the splice — a linked mob's combat-exit can never lose the wounds.
 * Disposition is NOT script-written (whether the talked-down thing is now neutral is adjudication).
 * An ad-hoc mob (no home occupant) is a no-op here → the caller's plain despawn stands.
 */
function maybeDemote(d: Dungeon, seg: (string | number)[], mob: unknown, ctx: Ctx): void {
  if (!isCombatMobsPath(seg) || !_.isObject(mob)) return;
  const m = mob as { id?: unknown; hp_cur?: unknown; hp_max?: unknown; status?: unknown; sprite?: unknown };
  if (typeof m.id !== 'string') return;
  const occ = findOccupant(d, m.id);
  if (!occ || occ.roomId !== d.player?.location) return; // ad-hoc, or cross-room (guarded) → leave alone
  const o = occ.occ;
  if (typeof m.hp_cur === 'number') o.hp_cur = m.hp_cur;
  if (typeof m.hp_max === 'number') o.hp_max = m.hp_max;
  if (typeof m.status === 'string') o.status = m.status;
  if (typeof m.sprite === 'string') o.sprite = m.sprite;
  ctx.log(`${m.id} disengaged — wounds/state written back to occupant`);
}

// ---------- per-verb appliers ----------

function applySet(d: Dungeon, cmd: Command, ctx: Ctx): void {
  const { path } = cmd;
  const seg = resolvePath(d, path);
  if (seg === null) return ctx.block(cmd, `set: no array item matching id/name in path '${path}'`);
  const newV = cmd.args[cmd.args.length - 1];
  const guard = guardWrite(d, seg, newV, 'write');
  if (!guard.allowed) return ctx.block(cmd, guard.reason!);

  const stored = _.get(d, seg);
  // Old-value confirmation: set emits [old, new]; compare claimed old to stored.
  // Treat null/undefined as equivalent — adding a brand-new path (e.g. a new exit)
  // reads back as `undefined`, but the preset grammar declares the old value as `null`;
  // both mean "absent", so that is a match, not a desync.
  const claimedOld = cmd.args[0];
  const bothAbsent = stored == null && claimedOld == null;
  if (cmd.args.length >= 2 && !bothAbsent && !_.isEqual(stored, claimedOld)) {
    ctx.desync(cmd, stored, claimedOld);
  }
  const finalV = clampForPath(d, seg, newV);
  _.set(d, seg, finalV);
  ctx.log(`${path}: ${fmt(stored)} -> ${fmt(finalV)}${reasonSuffix(cmd)}`);
  if (guard.reciprocal) applyReciprocal(d, guard.reciprocal, ctx);
  if (guard.depthStamp) applyDepthStamp(d, guard.depthStamp, ctx);
}

function applyAdd(d: Dungeon, cmd: Command, ctx: Ctx): void {
  const { path } = cmd;
  const delta = cmd.args[0];
  if (typeof delta !== 'number') return ctx.block(cmd, `add delta '${fmt(delta)}' is not a number`);
  const seg = resolvePath(d, path);
  if (seg === null) return ctx.block(cmd, `add: no array item matching id/name in path '${path}'`);
  const guard = guardWrite(d, seg, undefined, 'write');
  if (!guard.allowed) return ctx.block(cmd, guard.reason!);
  const stored = _.get(d, seg);
  // Use-based growth starts from rank 0: a missing path is the first mark, so
  // treat undefined as 0 and let the delta initialise it. A stored value that
  // EXISTS but is non-numeric is a real type error — still block that.
  const baseVal = stored === undefined ? 0 : stored;
  if (typeof baseVal !== 'number') return ctx.block(cmd, `add target '${path}' is not a number (${fmt(stored)})`);
  const finalV = clampForPath(d, seg, baseVal + delta);
  _.set(d, seg, finalV);
  ctx.log(`${path}: ${baseVal} -> ${finalV}${reasonSuffix(cmd)}`);
}

function applyRemove(d: Dungeon, cmd: Command, ctx: Ctx): void {
  const { path } = cmd;
  const seg = resolvePath(d, path);
  if (seg === null) return ctx.block(cmd, `remove: no array item matching id/name in path '${path}'`);
  const guard = guardWrite(d, seg, undefined, 'write');
  if (!guard.allowed) return ctx.block(cmd, guard.reason!);
  const target = _.get(d, seg);
  if (!Array.isArray(target)) return ctx.block(cmd, `remove target '${path}' is not an array`);
  const id = cmd.args[0];
  const count = typeof cmd.args[1] === 'number' ? cmd.args[1] : 1;

  // Match by element .id OR .name (conditions/effects key off `name`, like resolvePath),
  // else by deep value equality (invariant 2: must be present).
  let idx = target.findIndex(
    el => _.isObject(el) && ((el as { id?: unknown }).id === id || (el as { name?: unknown }).name === id),
  );
  if (idx === -1) idx = target.findIndex(el => _.isEqual(el, id));
  if (idx === -1) return ctx.block(cmd, `remove: '${fmt(id)}' not present in '${path}'`);

  const el = target[idx];
  // DEMOTION: removing a linked combat mob writes its wounds back onto its home occupant first
  // (ad-hoc mobs are a no-op → plain despawn). Must read the mob before it is spliced out.
  maybeDemote(d, seg, el, ctx);
  if (_.isObject(el) && typeof (el as { qty?: unknown }).qty === 'number') {
    const item = el as { qty: number };
    if (item.qty < count) return ctx.block(cmd, `remove: insufficient qty of '${fmt(id)}' in '${path}'`);
    item.qty -= count;
    if (item.qty <= 0) target.splice(idx, 1);
    ctx.log(`${path}: removed ${count}x ${fmt(id)}${reasonSuffix(cmd)}`);
  } else {
    target.splice(idx, 1);
    ctx.log(`${path}: removed ${fmt(id)}${reasonSuffix(cmd)}`);
  }
}

function applyUnset(d: Dungeon, cmd: Command, ctx: Ctx): void {
  const { path } = cmd;
  const seg = resolvePath(d, path);
  if (seg === null) return ctx.block(cmd, `unset: no array item matching id/name in path '${path}'`);
  const guard = guardWrite(d, seg, undefined, 'unset');
  if (!guard.allowed) return ctx.block(cmd, guard.reason!);
  if (!_.has(d, seg)) return ctx.block(cmd, `unset: '${path}' not present`);
  const stored = _.get(d, seg);
  _.unset(d, seg);
  ctx.log(`${path}: unset (was ${fmt(stored)})${reasonSuffix(cmd)}`);
}

// A brand-new room is being created when the path is exactly `rooms.<id>` and nothing lives there
// yet. (Building onto an existing room addresses a subfield, seg.length > 2.)
const isRoomCreation = (seg: (string | number)[], target: unknown): boolean =>
  seg.length === 2 && seg[0] === 'rooms' && target === undefined;

// Backfill schema defaults on a model-supplied object so OMITTED fields actually materialise. The
// applier writes the model's object verbatim; without this a partial `_.assign('rooms.RNN', {...})`
// leaves `occupants`/`depth`/`ambient_light`/`region` simply ABSENT until a persist/re-read round-
// trips through the schema — the bug behind vanished figures (a later `_.insert` into a missing
// `occupants` array degraded to a bare-object set) and new rooms dropping off the automap (no
// `depth`). safeParse so a malformed field can never throw or lose the model's data (falls back to
// the raw object, i.e. today's behaviour, and logs).
function backfillDefaults<T>(schema: { safeParse: (v: unknown) => { success: boolean; data?: T } }, value: unknown, label: string, ctx: Ctx): unknown {
  const r = schema.safeParse(value);
  if (r.success) return r.data;
  ctx.log(`[WARN] ${label}: schema backfill failed, storing raw`);
  return value;
}

function applyAssign(d: Dungeon, cmd: Command, ctx: Ctx): void {
  const { path } = cmd;
  const seg = resolvePath(d, path);
  if (seg === null) return ctx.block(cmd, `${cmd.type}: no array item matching id/name in path '${path}'`);
  let value = cmd.args[cmd.args.length - 1];
  const guard = guardWrite(d, seg, value, 'write');
  if (!guard.allowed) return ctx.block(cmd, guard.reason!);
  const target = _.get(d, seg);
  if (cmd.type === 'insert') {
    // An insert must land in an ARRAY. When the parent was created earlier in this same block
    // WITHOUT the field (e.g. a room made by a partial `_.assign` that omitted `occupants`), the
    // array doesn't exist yet — CREATE it rather than fall through to a bare-object `_.set`, which
    // silently corrupts every `Array.isArray` reader (the figure-vanishing bug). A target that
    // exists but is a non-array scalar/object is a real type error and blocks.
    let arr = target;
    if (arr === undefined) {
      arr = [];
      _.set(d, seg, arr);
    }
    if (!Array.isArray(arr)) return ctx.block(cmd, `insert: target '${path}' is not an array`);
    // Occupant lifecycle: id-uniqueness (occupants) / promotion-or-locality (combat.mobs). The
    // link runs INLINE so subsequent commands in the same block can already address the mob.
    const disp = occupantInsertDisposition(d, seg, value);
    if (disp.kind === 'block') return ctx.block(cmd, disp.reason);
    // A newly-listed occupant is defaulted through its schema so a partial record (the model rarely
    // emits hp/inventory/tags) reads back complete — parity with applyFlights' occupant creation.
    if (isOccupantsPath(seg)) value = backfillDefaults(OccupantSchema, value, `occupant insert '${path}'`, ctx);
    arr.push(value);
    ctx.log(`${path}: inserted ${fmt(value)}${reasonSuffix(cmd)}`);
    if (disp.kind === 'promote') linkPromotion(arr[arr.length - 1] as Record<string, unknown>, disp.occ, ctx);
    return;
  }
  // Creating a room from a (usually partial) `_.assign` → backfill RoomSchema defaults so every
  // omitted field exists from turn one (see backfillDefaults). Depth is stamped to the schema
  // default 1 here and CORRECTED by computeDepthStamp when the discovery link is written.
  if (isRoomCreation(seg, target) && _.isPlainObject(value)) {
    value = backfillDefaults(RoomSchema, value, `room create '${path}'`, ctx);
  }
  if (_.isPlainObject(target) && _.isPlainObject(value)) {
    _.assign(target as object, value as object);
    ctx.log(`${path}: assigned ${fmt(value)}${reasonSuffix(cmd)}`);
  } else {
    const stored = _.get(d, seg);
    _.set(d, seg, value);
    ctx.log(`${path}: ${fmt(stored)} -> ${fmt(value)}${reasonSuffix(cmd)}`);
  }
  if (guard.reciprocal) applyReciprocal(d, guard.reciprocal, ctx);
  if (guard.depthStamp) applyDepthStamp(d, guard.depthStamp, ctx);
}

// ---------- light economy (script-owned; the model never tracks ticks) ----------

const isLitSource = (it: unknown): it is Item =>
  _.isObject(it) && (it as Item).lit === true && typeof (it as Item).fuel === 'number';

/** Every array that can hold a light-source Item: the pack + every room's floor. */
function lightContainers(d: Dungeon): Item[][] {
  const out: Item[][] = [];
  if (Array.isArray(d.inventory)) out.push(d.inventory as Item[]);
  for (const room of Object.values(d.rooms ?? {})) {
    if (room && Array.isArray(room.contents)) out.push(room.contents as Item[]);
  }
  return out;
}

/** Player's current illumination, derived from any LIT source carried or in the current room. */
function deriveLight(d: Dungeon): Dungeon['light'] {
  const carried = (d.inventory ?? []).find(isLitSource);
  const loc = d.player?.location;
  const room = loc ? d.rooms?.[loc] : undefined;
  const here = room ? (room.contents ?? []).find(isLitSource) : undefined;
  const src = carried ?? here;
  if (src) return { source: src.name ?? 'light', ticks_remaining: src.fuel as number };
  // Ambient room light (a shaft of daylight, lava glow, a perpetual flame): the room itself is
  // lit, with no consumable source — so no ticks. The description doubles as the Light source.
  if (room?.ambient_light) return { source: room.ambient_light, ticks_remaining: null };
  return null;
}

/**
 * Deterministic light burn-down + derivation (the milestone of "the script does the math"):
 * burn every LIT source by `turnDelta` (a torch burns whether carried, dropped, or left in
 * another room); a source that reaches 0 is spent and removed. Then recompute the top-level
 * `light` block from whatever is lit in the player's pack or current room. Strict: nothing lit
 * → `light: null` (so snuffing genuinely goes dark). The model only flips `lit` and moves the
 * torch around; it never writes ticks or `light`.
 */
function applyLight(d: Dungeon, turnDelta: number, ctx: Ctx): void {
  if (turnDelta > 0) {
    for (const arr of lightContainers(d)) {
      for (let i = arr.length - 1; i >= 0; i--) {
        const it = arr[i];
        if (isLitSource(it)) {
          it.fuel = Math.max(0, (it.fuel as number) - turnDelta);
          if (it.fuel <= 0) {
            arr.splice(i, 1);
            ctx.log(`${it.name ?? it.id} burned out`);
          }
        }
      }
    }
  }
  d.light = deriveLight(d);
}

/**
 * Script-owned death resolution: any combat mob the model has marked `status:'dead'` leaves a
 * CORPSE object in the player's current room and is then removed from combat. This is the
 * mechanical "a slain thing leaves a body" — exactly the forgettable bookkeeping that must not
 * depend on the model remembering to emit it. Loot is DEFERRED: the fresh corpse carries nothing;
 * the model fills the room's contents with what it held when the body is searched (lazy reveal).
 * Fleeing/despawning a mob stays a plain `_.remove`, so ONLY an explicit death-mark drops a body.
 * Idempotent: a corpse id already present is not duplicated.
 */
function applyDeaths(d: Dungeon, ctx: Ctx): void {
  const mobs = d.combat?.mobs;
  if (!Array.isArray(mobs) || mobs.length === 0) return;
  const loc = d.player?.location;
  const room = loc ? d.rooms?.[loc] : undefined;
  for (let i = mobs.length - 1; i >= 0; i--) {
    const mob = mobs[i];
    if (!mob || mob.status !== 'dead') continue;
    mobs.splice(i, 1);
    if (room && Array.isArray(room.contents)) {
      const corpseId = `${mob.id}_corpse`;
      if (!room.contents.some(c => c && (c as Item).id === corpseId)) {
        room.contents.push(ItemSchema.parse({ id: corpseId, name: `${mob.name} corpse`, kind: 'corpse' }));
      }
      ctx.log(`${mob.name} slain — corpse left in ${room.name ?? loc}`);
      // Linked mob: remove its home occupant and CONSERVE its tracked goods — every item in the
      // occupant's inventory spills onto the floor (stack-merged), visible + takeable. Monsters
      // and most NPCs carry `[]`, so their corpses stay empty and lazy-reveal loot is unchanged.
      const occ = findOccupant(d, mob.id);
      if (occ && occ.roomId === loc) {
        const goods = occ.occ.inventory;
        if (Array.isArray(goods) && goods.length > 0) {
          for (const g of goods) {
            if (isStackable(g)) mergeOrPush(room.contents, g as Item, (g as Item).qty ?? 1);
            else room.contents.push(_.cloneDeep(g) as Item); // a light source moves intact
          }
          ctx.log(`${mob.name}'s goods spill into ${room.name ?? loc}`);
        }
        d.rooms[occ.roomId].occupants.splice(occ.idx, 1);
      }
    } else {
      ctx.log(`${mob.name} slain (no current room to leave a corpse in)`);
    }
  }
}

/**
 * Script-owned FLIGHT resolution (mirrors applyDeaths): any AD-HOC combat mob the model marked
 * `status:'fled'` becomes a fresh hostile occupant latent in the player's current room, then leaves
 * combat — the latent-threat case the occupants layer exists for. A plain `_.remove` on an ad-hoc
 * mob stays a true despawn; ONLY the fled-mark persists it. When the room ALREADY holds this
 * occupant (a mob PROMOTED from here, now fleeing rather than being `remove`d) it is not duplicated —
 * instead its wounds/status/sprite are written BACK onto the home occupant, the same persistence the
 * demotion path gives. Where it goes is v1-simple (here); relocating it deeper is a model `_.move`.
 */
function applyFlights(d: Dungeon, ctx: Ctx): void {
  const mobs = d.combat?.mobs;
  if (!Array.isArray(mobs) || mobs.length === 0) return;
  const loc = d.player?.location;
  const room = loc ? d.rooms?.[loc] : undefined;
  for (let i = mobs.length - 1; i >= 0; i--) {
    const mob = mobs[i];
    if (!mob || mob.status !== 'fled') continue;
    mobs.splice(i, 1);
    if (room && Array.isArray(room.occupants)) {
      const existing = room.occupants.find(o => o && o.id === mob.id);
      if (existing) {
        // A LINKED mob (promoted from THIS room) that fled instead of being `remove`d: write its
        // combat state BACK onto the home occupant, so the wound survives no matter whether the
        // model demotes via `remove` or just marks `status:'fled'` (the natural emission). Same
        // anti-drift persistence the demotion path gives (maybeDemote); disposition stays
        // model-owned (mercy/talk-down is adjudication, not the script's call).
        if (typeof mob.hp_cur === 'number') existing.hp_cur = mob.hp_cur;
        if (typeof mob.hp_max === 'number') existing.hp_max = mob.hp_max;
        if (typeof mob.sprite === 'string') existing.sprite = mob.sprite;
        existing.status = 'fled here';
        ctx.log(`${mob.name} fled — home occupant kept, wounds carried (lurking in ${room.name ?? loc})`);
      } else {
        room.occupants.push(
          OccupantSchema.parse({
            id: mob.id,
            name: mob.name,
            role: 'monster',
            disposition: 'hostile',
            type: mob.type ?? '',
            hp_cur: mob.hp_cur ?? null,
            hp_max: mob.hp_max ?? null,
            status: 'fled here',
            sprite: mob.sprite ?? null,
          }),
        );
        ctx.log(`${mob.name} fled — now lurking in ${room.name ?? loc}`);
      }
    } else {
      ctx.log(`${mob.name} fled (no current room to lurk in)`);
    }
  }
}

/** A stackable (non-light) object: not a light source, so it may be split/merged by qty. */
const isStackable = (it: unknown): it is Item => _.isObject(it) && (it as Item).fuel == null;

/**
 * Add `count` of a stackable proto into a destination array — MERGING into an existing same-id
 * stack (so partial/whole moves can't leave duplicate ids that break id-addressing), else pushing
 * a fresh, un-equipped clone at qty=count. Conserves quantity on the destination side.
 */
function mergeOrPush(dest: Item[], proto: Item, count: number): void {
  const existing = dest.find(x => isStackable(x) && (x as Item).id === proto.id);
  if (existing) {
    (existing as Item).qty = ((existing as Item).qty ?? 1) + count;
    return;
  }
  const clone = _.cloneDeep(proto);
  clone.qty = count;
  clone.equipped = false;
  clone.worn = false;
  dest.push(clone);
}

/**
 * Relocate an array element between two array containers, preserving its full state — the
 * primitive behind drop / pick up / stash. `_.move('inventory.torch_1', 'rooms.R05.contents')`.
 * The object moves intact (a lit torch keeps its live, script-owned fuel), which is exactly why
 * the model can't do this with remove+insert. Leaving a slot un-equips the item.
 *
 * An optional third arg is a COUNT: `_.move('rooms.R02.contents.clay_jars', 'inventory', 1)` takes
 * just 1 of a stack — the script decrements the source stack and merges into a same-id stack at
 * the destination, so "take/drop N of M" is one verb the model can't desync. A count is ignored
 * for light sources (they don't stack); a count ≥ the stack moves the whole object; a count ≤ 0 or
 * above the stack is blocked.
 */
function applyMove(d: Dungeon, cmd: Command, ctx: Ctx): void {
  const fromPath = cmd.path;
  const toPath = cmd.args[0];
  if (typeof toPath !== 'string') return ctx.block(cmd, `move: destination path missing`);
  const fromSeg = resolvePath(d, fromPath);
  if (fromSeg === null || fromSeg.length === 0) return ctx.block(cmd, `move: source '${fromPath}' not found`);
  const lastIdx = fromSeg[fromSeg.length - 1];
  const parent = _.get(d, fromSeg.slice(0, -1));
  if (typeof lastIdx !== 'number' || !Array.isArray(parent)) {
    return ctx.block(cmd, `move: source '${fromPath}' is not an array element`);
  }
  const toSeg = resolvePath(d, toPath);
  if (toSeg === null) return ctx.block(cmd, `move: destination '${toPath}' not found`);
  const dest = _.get(d, toSeg);
  if (!Array.isArray(dest)) return ctx.block(cmd, `move: destination '${toPath}' is not an array`);

  const item = parent[lastIdx] as Item;
  const stackable = isStackable(item);
  const haveQty = _.isObject(item) && typeof item.qty === 'number' ? item.qty : 1;
  const count = typeof cmd.args[1] === 'number' ? Math.floor(cmd.args[1]) : null;

  // PARTIAL move: a positive count below the stack size, on a non-light stack.
  if (count !== null && stackable) {
    if (count <= 0 || count > haveQty) {
      return ctx.block(cmd, `move: invalid count ${count} for '${fromPath}' (have ${haveQty})`);
    }
    if (count < haveQty) {
      item.qty = haveQty - count;
      mergeOrPush(dest as Item[], item, count);
      ctx.log(`moved ${count}x ${fmt(item.id)}: ${fromPath} -> ${toPath}${reasonSuffix(cmd)}`);
      return;
    }
    // count === haveQty → fall through to a whole move.
  }

  // WHOLE move: relocate the actual object intact (a lit torch keeps its live fuel).
  parent.splice(lastIdx, 1);
  // A dropped/stashed ITEM isn't in a wield/wear slot — but only reset keys the object already
  // HAS, so relocating an occupant (which has no equipped/worn) grafts no junk keys (spec §3.5).
  if (_.isObject(item)) {
    const obj = item as Record<string, unknown>;
    if ('equipped' in obj) obj.equipped = false;
    if ('worn' in obj) obj.worn = false;
  }
  // Merge a whole stackable move into an existing same-id stack at the destination (no dup ids).
  if (stackable) {
    const existing = (dest as Item[]).find(x => isStackable(x) && (x as Item).id === item.id);
    if (existing) {
      (existing as Item).qty = ((existing as Item).qty ?? 1) + haveQty;
      ctx.log(`moved ${fmt(item.id)} (x${haveQty}): ${fromPath} -> ${toPath}${reasonSuffix(cmd)}`);
      return;
    }
  }
  dest.push(item);
  ctx.log(`moved ${fmt(_.isObject(item) ? (item as Item).id : item)}: ${fromPath} -> ${toPath}${reasonSuffix(cmd)}`);
}

/**
 * Script-owned skill progression (§5 invariant 3): roll accumulated use-marks into rank-ups.
 * The model only ever increments `marks`; the SCRIPT decides when those become a rank — never
 * trust the model to rank up (in live play it simply forgot to). Each rank costs `3 + 2*rank`
 * marks; excess marks roll OVER into the next rank, so a big single-turn gain can chain several
 * rank-ups at once. Rank caps at 5, where marks are clamped to the (now unreachable) threshold so
 * a maxed skill reads e.g. 13/13. `marks_needed` is always recomputed from rank, so a stale or
 * model-seeded value self-heals. Runs after the model's mutations, like the light economy.
 */
function applySkillRanks(d: Dungeon, ctx: Ctx): void {
  const skills = d.player?.skills;
  if (!skills || typeof skills !== 'object') return;
  const MAX_RANK = 5;
  for (const [name, skill] of Object.entries(skills)) {
    if (!skill || typeof skill !== 'object') continue;
    const s = skill as { rank?: number; marks?: number; marks_needed?: number };
    let rank = typeof s.rank === 'number' ? s.rank : 0;
    let marks = typeof s.marks === 'number' ? s.marks : 0;
    let needed = 3 + 2 * rank;
    while (marks >= needed && rank < MAX_RANK) {
      marks -= needed; // roll the excess over, don't reset to 0
      rank += 1;
      needed = 3 + 2 * rank; // recompute the next threshold
      ctx.log(`rank up: ${name} → rank ${rank}`);
    }
    if (rank >= MAX_RANK) {
      rank = MAX_RANK;
      needed = 3 + 2 * MAX_RANK; // 13
      if (marks > needed) marks = needed; // maxed: clamp, never overflow
    }
    s.rank = rank;
    s.marks = marks;
    s.marks_needed = needed;
  }
}

/**
 * Apply a list of commands to a dungeon tree. Pure: the input is deep-cloned and
 * never mutated; the new tree is returned in `result.dungeon`.
 */
export function applyCommands(input: Dungeon, commands: Command[], opts: ApplyOptions = {}): ApplyResult {
  const d = _.cloneDeep(input);
  const warn = opts.warn ?? (() => {});
  if (opts.clearDeltaLog !== false) d.delta_log = [];
  if (!Array.isArray(d.delta_log)) d.delta_log = [];

  const blocked: BlockedEntry[] = [];
  const desync: DesyncEntry[] = [];
  const ctx: Ctx = {
    log: msg => d.delta_log.push(msg),
    block: (cmd, reason) => {
      const msg = `[BLOCKED] ${cmd.type} ${cmd.path}: ${reason}`;
      d.delta_log.push(msg);
      blocked.push({ cmd, reason });
      warn(msg);
    },
    desync: (cmd, stored, claimed) => {
      const msg = `[DESYNC] ${cmd.path}: stored ${fmt(stored)} but model claimed old ${fmt(claimed)} (applied anyway)`;
      d.delta_log.push(msg);
      desync.push({ cmd, stored, claimed });
      warn(msg);
    },
  };

  for (const cmd of commands) {
    switch (cmd.type) {
      case 'set':
        applySet(d, cmd, ctx);
        break;
      case 'add':
        applyAdd(d, cmd, ctx);
        break;
      case 'remove':
        applyRemove(d, cmd, ctx);
        break;
      case 'unset':
      case 'delete':
        applyUnset(d, cmd, ctx);
        break;
      case 'assign':
      case 'insert':
        applyAssign(d, cmd, ctx);
        break;
      case 'move':
        applyMove(d, cmd, ctx);
        break;
    }
  }

  // Script-owned death resolution: turn any mob the model marked `status:'dead'` into a corpse
  // in the current room and drop it from combat. Runs after the model's mutations, before light.
  // Deaths BEFORE flights so the two markers can't both fire on one mob (dead is processed first).
  applyDeaths(d, ctx);

  // Script-owned flight resolution: turn any ad-hoc mob marked `status:'fled'` into a latent
  // hostile occupant in the current room and drop it from combat. Right after deaths, before light.
  applyFlights(d, ctx);

  // Script-owned light economy: burn lit sources by however many turns passed this update,
  // then re-derive the authoritative `light` block. Runs once, after the model's mutations.
  const oldTurn = typeof input.meta?.turn === 'number' ? input.meta.turn : 0;
  const newTurn = typeof d.meta?.turn === 'number' ? d.meta.turn : oldTurn;
  applyLight(d, Math.max(0, newTurn - oldTurn), ctx);

  // Script-owned skill progression: roll accumulated marks into rank-ups (§5 invariant 3).
  applySkillRanks(d, ctx);

  return { dungeon: d, delta_log: d.delta_log, blocked, desync };
}
