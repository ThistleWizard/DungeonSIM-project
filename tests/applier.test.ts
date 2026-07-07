import { describe, expect, it } from 'vitest';
import { applyCommands } from '../src/applier.js';
import { DungeonSchema, emptyDungeon } from '../src/schema.js';
import type { Command, CommandType } from '../src/types.js';

const cmd = (type: CommandType, path: string, args: unknown[] = [], reason = ''): Command => ({
  type,
  path,
  args,
  reason,
  raw: '',
});

const base = () =>
  DungeonSchema.parse({
    player: { hp: { cur: 8, max: 10 } },
    light: { source: 'torch', ticks_remaining: 5 },
    inventory: [
      { id: 'torch', name: 'Torch', qty: 2 },
      { id: 'key', name: 'Rusty Key', qty: 1 },
    ],
    rooms: {
      R01: { id: 'R01', name: 'Entry', exits: { north: { to: 'R02', type: 'door', state: 'locked' } } },
      R02: { id: 'R02', name: 'Hall' },
    },
  });

describe('applyCommands — id-keyed array addressing', () => {
  it('sets a field on an inventory item addressed by id', () => {
    const r = applyCommands(base(), [cmd('set', 'inventory.key.equipped', [false, true], 'wield the key?')]);
    const key = r.dungeon.inventory.find(i => i.id === 'key')!;
    expect(key.equipped).toBe(true);
    expect(r.blocked).toEqual([]);
  });

  it('decrements charges on a specific item via add', () => {
    const d = DungeonSchema.parse({
      inventory: [{ id: 'wand', name: 'Wand of Sparks', qty: 1, charges: 5 }],
    });
    const r = applyCommands(d, [cmd('add', 'inventory.wand.charges', [-1], 'zap')]);
    expect(r.dungeon.inventory[0].charges).toBe(4);
  });

  it('assigns multiple fields to an item at once', () => {
    const r = applyCommands(base(), [cmd('assign', 'inventory.torch', [{ equipped: true, notes: 'held aloft' }])]);
    const torch = r.dungeon.inventory.find(i => i.id === 'torch')!;
    expect(torch.equipped).toBe(true);
    expect(torch.notes).toBe('held aloft');
    expect(torch.qty).toBe(2); // untouched
  });

  it('blocks (does not corrupt) a path whose id is not present', () => {
    const warns: string[] = [];
    const r = applyCommands(base(), [cmd('set', 'inventory.flute.equipped', [null, true])], {
      warn: m => warns.push(m),
    });
    expect(r.blocked).toHaveLength(1);
    expect(r.dungeon.inventory).toHaveLength(2); // tree intact, no junk key created
    expect((r.dungeon.inventory as any).flute).toBeUndefined();
    expect(warns.join()).toMatch(/no array item matching/);
  });

  it('clamps mob hp addressed by mob id (resolution makes the clamp fire)', () => {
    const d = DungeonSchema.parse({
      combat: {
        active: true,
        mobs: [{ id: 'drowned_01', type: 'drowned', name: 'Drowned', hp_cur: 6, hp_max: 8 }],
      },
    });
    const r = applyCommands(d, [cmd('add', 'combat.mobs.drowned_01.hp_cur', [-99])]);
    expect(r.dungeon.combat.mobs[0].hp_cur).toBe(0); // clamped to [0, max], not -93
  });

  it('still consumes a stacked item via remove(id, n) — the torch idiom', () => {
    const r = applyCommands(base(), [cmd('remove', 'inventory', ['torch', 1], 'lit one torch')]);
    const torch = r.dungeon.inventory.find(i => i.id === 'torch')!;
    expect(torch.qty).toBe(1);
    expect(r.blocked).toEqual([]);
  });
});

describe('occupants — lifecycle (promote / demote / flee / death)', () => {
  // A world with a listed occupant (a wounded goblin) in the player's current room, plus a
  // merchant with tracked stock, so the whole lifecycle can be exercised.
  const world = () =>
    DungeonSchema.parse({
      player: { location: 'R02', hp: { cur: 10, max: 10 } },
      rooms: {
        R02: {
          id: 'R02',
          name: 'Forge',
          contents: [],
          occupants: [
            {
              id: 'goblin_03',
              name: 'scarred goblin',
              role: 'monster',
              disposition: 'hostile',
              type: 'goblin',
              hp_cur: 3,
              hp_max: 10,
              status: 'wounded',
              sprite: 'pack:goblin_07',
            },
            {
              id: 'korag_smith',
              name: 'Korag',
              role: 'merchant',
              disposition: 'friendly',
              inventory: [
                { id: 'iron_lantern', name: 'Iron Lantern', qty: 1 },
                { id: 'gold', name: 'gold', qty: 40 },
              ],
            },
          ],
        },
        R05: { id: 'R05', name: 'Sump', occupants: [] },
      },
    });

  it('PROMOTION: a combat.mobs insert reusing an occupant id links; occupant state wins', () => {
    // The model re-rolls the goblin at full hp; the engine forces the stored wounds + sprite.
    const r = applyCommands(world(), [
      cmd('insert', 'combat.mobs', [
        { id: 'goblin_03', type: 'goblin', name: 'goblin', hp_cur: 10, hp_max: 10 },
      ]),
    ]);
    expect(r.blocked).toEqual([]);
    const mob = r.dungeon.combat.mobs.find(m => m.id === 'goblin_03')!;
    expect(mob.hp_cur).toBe(3); // occupant wound wins over the re-roll
    expect(mob.hp_max).toBe(10);
    expect(mob.name).toBe('scarred goblin'); // occupant name wins
    expect(mob.sprite).toBe('pack:goblin_07'); // sprite lock carried onto the mob
    // occupant STAYS in the room (persistent home; engagement is derived)
    expect(r.dungeon.rooms.R02.occupants.some(o => o.id === 'goblin_03')).toBe(true);
    expect(r.delta_log.some(l => /overwrote|engaged|promoted/i.test(l))).toBe(true);
  });

  it('PROMOTION LOCALITY: a mob insert for an occupant in ANOTHER room is blocked', () => {
    const d = world();
    // move the goblin record to R05 (not the player's room) via a straight assign to occupants
    d.rooms.R05.occupants.push(d.rooms.R02.occupants.shift()!);
    const r = applyCommands(d, [
      cmd('insert', 'combat.mobs', [{ id: 'goblin_03', type: 'goblin', name: 'goblin', hp_cur: 10, hp_max: 10 }]),
    ]);
    expect(r.blocked).toHaveLength(1);
    expect(r.blocked[0].reason).toMatch(/elsewhere|current room|move it/i);
    expect(r.dungeon.combat.mobs).toHaveLength(0); // not promoted
  });

  it('AD-HOC insert (unknown id) is a plain mob — regression, today’s behavior', () => {
    const r = applyCommands(world(), [
      cmd('insert', 'combat.mobs', [{ id: 'rat_king', type: 'rat', name: 'Rat King', hp_cur: 6, hp_max: 6 }]),
    ]);
    expect(r.blocked).toEqual([]);
    const mob = r.dungeon.combat.mobs.find(m => m.id === 'rat_king')!;
    expect(mob.hp_cur).toBe(6); // model's values kept — nothing to override
  });

  it('null-hp occupant (never fought) takes the model’s inserted hp', () => {
    const d = world();
    const g = d.rooms.R02.occupants.find(o => o.id === 'goblin_03')!;
    g.hp_cur = null;
    g.hp_max = null;
    const r = applyCommands(d, [
      cmd('insert', 'combat.mobs', [{ id: 'goblin_03', type: 'goblin', name: 'goblin', hp_cur: 8, hp_max: 8 }]),
    ]);
    const mob = r.dungeon.combat.mobs.find(m => m.id === 'goblin_03')!;
    expect(mob.hp_cur).toBe(8);
    expect(mob.hp_max).toBe(8);
  });

  it('DEMOTION: _.remove on a linked mob writes wounds back and the occupant persists', () => {
    // promote, deal damage, then talk it down (remove) — the occupant should keep the new wound.
    const r = applyCommands(world(), [
      cmd('insert', 'combat.mobs', [{ id: 'goblin_03', type: 'goblin', name: 'scarred goblin', hp_cur: 3, hp_max: 10 }]),
      cmd('set', 'combat.mobs.goblin_03.hp_cur', [3, 1], 'gut punch'),
      cmd('set', 'combat.mobs.goblin_03.status', ['wounded', 'reeling']),
      cmd('remove', 'combat.mobs', ['goblin_03'], 'talked down'),
    ]);
    expect(r.blocked).toEqual([]);
    expect(r.dungeon.combat.mobs).toHaveLength(0);
    const occ = r.dungeon.rooms.R02.occupants.find(o => o.id === 'goblin_03')!;
    expect(occ.hp_cur).toBe(1); // wound written back
    expect(occ.status).toBe('reeling');
    expect(occ.disposition).toBe('hostile'); // NOT script-written — model must set it separately
  });

  it('DEMOTION vs DESPAWN: _.remove on an ad-hoc mob despawns (regression)', () => {
    const r = applyCommands(world(), [
      cmd('insert', 'combat.mobs', [{ id: 'rat_king', type: 'rat', name: 'Rat King', hp_cur: 6, hp_max: 6 }]),
      cmd('remove', 'combat.mobs', ['rat_king'], 'scurried off'),
    ]);
    expect(r.dungeon.combat.mobs).toHaveLength(0);
    // no new occupant created — a plain despawn
    expect(r.dungeon.rooms.R02.occupants.some(o => o.id === 'rat_king')).toBe(false);
  });

  it('FLIGHT: status:"fled" on an ad-hoc mob leaves a hostile occupant here', () => {
    const r = applyCommands(world(), [
      cmd('insert', 'combat.mobs', [{ id: 'rat_king', type: 'rat', name: 'Rat King', hp_cur: 4, hp_max: 6, sprite: 'pack:rat_2' }]),
      cmd('set', 'combat.mobs.rat_king.status', ['', 'fled'], 'dove into the drain'),
    ]);
    expect(r.dungeon.combat.mobs).toHaveLength(0); // cleared from combat
    const occ = r.dungeon.rooms.R02.occupants.find(o => o.id === 'rat_king')!;
    expect(occ).toBeTruthy();
    expect(occ.role).toBe('monster');
    expect(occ.disposition).toBe('hostile');
    expect(occ.hp_cur).toBe(4); // wound carried
    expect(occ.status).toBe('fled here');
    expect(occ.sprite).toBe('pack:rat_2');
  });

  it('FLIGHT is idempotent — re-applying does not duplicate the occupant', () => {
    const d = world();
    const once = applyCommands(d, [
      cmd('insert', 'combat.mobs', [{ id: 'rat_king', type: 'rat', name: 'Rat King', hp_cur: 4, hp_max: 6 }]),
      cmd('set', 'combat.mobs.rat_king.status', ['', 'fled']),
    ]);
    const twice = applyCommands(once.dungeon, []); // no commands, passes re-run
    expect(twice.dungeon.rooms.R02.occupants.filter(o => o.id === 'rat_king')).toHaveLength(1);
  });

  it('DEATH: a linked mob death drops a corpse, removes the occupant, and spills tracked goods', () => {
    // engage the merchant (unusual but valid), kill him — his stall should hit the floor.
    const r = applyCommands(world(), [
      cmd('insert', 'combat.mobs', [{ id: 'korag_smith', type: '', name: 'Korag', hp_cur: 12, hp_max: 12 }]),
      cmd('set', 'combat.mobs.korag_smith.status', ['', 'dead'], 'felled'),
    ]);
    // corpse in the room
    expect(r.dungeon.rooms.R02.contents.some(c => c.id === 'korag_smith_corpse' && c.kind === 'corpse')).toBe(true);
    // occupant gone
    expect(r.dungeon.rooms.R02.occupants.some(o => o.id === 'korag_smith')).toBe(false);
    // tracked stock spilled onto the floor (conservation)
    expect(r.dungeon.rooms.R02.contents.find(c => c.id === 'iron_lantern')?.qty).toBe(1);
    expect(r.dungeon.rooms.R02.contents.find(c => c.id === 'gold')?.qty).toBe(40);
    expect(r.dungeon.combat.mobs).toHaveLength(0);
  });

  it('DEATH of a plain monster leaves an EMPTY corpse (lazy-reveal loot regression)', () => {
    const r = applyCommands(world(), [
      cmd('insert', 'combat.mobs', [{ id: 'goblin_03', type: 'goblin', name: 'scarred goblin', hp_cur: 3, hp_max: 10 }]),
      cmd('set', 'combat.mobs.goblin_03.status', ['wounded', 'dead'], 'slain'),
    ]);
    const corpse = r.dungeon.rooms.R02.contents.find(c => c.id === 'goblin_03_corpse');
    expect(corpse).toBeTruthy();
    // the goblin carried no tracked inventory → nothing extra spilled; corpse stays empty
    expect(r.dungeon.rooms.R02.contents.filter(c => c.kind !== 'corpse')).toHaveLength(0);
    expect(r.dungeon.rooms.R02.occupants.some(o => o.id === 'goblin_03')).toBe(false);
  });
});

describe('occupants — invariants & shops', () => {
  const world = () =>
    DungeonSchema.parse({
      player: { location: 'R02' },
      inventory: [{ id: 'gold', name: 'gold', qty: 50 }],
      rooms: {
        R02: {
          id: 'R02',
          name: 'Forge',
          occupants: [
            {
              id: 'korag_smith',
              name: 'Korag',
              role: 'merchant',
              disposition: 'friendly',
              hp_cur: 12,
              hp_max: 12,
              inventory: [
                { id: 'iron_lantern', name: 'Iron Lantern', qty: 1 },
                { id: 'gold', name: 'gold', qty: 40 },
              ],
            },
          ],
        },
        R05: { id: 'R05', name: 'Sump', occupants: [] },
      },
    });

  it('occupants are mutable — set on disposition applies; a fudged old value flags DESYNC', () => {
    const r = applyCommands(world(), [
      cmd('set', 'rooms.R02.occupants.korag_smith.disposition', ['friendly', 'neutral'], 'you shorted him'),
    ]);
    expect(r.blocked).toEqual([]);
    expect(r.dungeon.rooms.R02.occupants[0].disposition).toBe('neutral');
    const bad = applyCommands(world(), [
      cmd('set', 'rooms.R02.occupants.korag_smith.disposition', ['hostile', 'neutral']),
    ]);
    expect(bad.desync).toHaveLength(1);
  });

  it('blocks a duplicate-id occupant insert', () => {
    const r = applyCommands(world(), [
      cmd('insert', 'rooms.R05.occupants', [{ id: 'korag_smith', name: 'Impostor' }]),
    ]);
    expect(r.blocked).toHaveLength(1);
    expect(r.blocked[0].reason).toMatch(/duplicate|already/i);
  });

  it('clamps occupant hp_cur to [0, hp_max]', () => {
    const r = applyCommands(world(), [cmd('add', 'rooms.R02.occupants.korag_smith.hp_cur', [-99])]);
    expect(r.dungeon.rooms.R02.occupants[0].hp_cur).toBe(0);
  });

  it('occupant _.move between rooms carries state and grafts no equip keys', () => {
    const r = applyCommands(world(), [cmd('move', 'rooms.R02.occupants.korag_smith', ['rooms.R05.occupants'])]);
    expect(r.blocked).toEqual([]);
    expect(r.dungeon.rooms.R02.occupants).toHaveLength(0);
    const moved = r.dungeon.rooms.R05.occupants.find(o => o.id === 'korag_smith')!;
    expect(moved).toBeTruthy();
    expect(moved.role).toBe('merchant'); // state intact
    expect((moved as any).equipped).toBeUndefined(); // no junk keys grafted
    expect((moved as any).worn).toBeUndefined();
  });

  it('SHOP: buy + pay is two moves that conserve both sides (incl. partial gold)', () => {
    const r = applyCommands(world(), [
      cmd('move', 'rooms.R02.occupants.korag_smith.inventory.iron_lantern', ['inventory'], 'bought'),
      cmd('move', 'inventory.gold', ['rooms.R02.occupants.korag_smith.inventory', 12], 'payment'),
    ]);
    expect(r.blocked).toEqual([]);
    // lantern now in the pack
    expect(r.dungeon.inventory.find(i => i.id === 'iron_lantern')?.qty).toBe(1);
    // player gold 50 - 12 = 38
    expect(r.dungeon.inventory.find(i => i.id === 'gold')?.qty).toBe(38);
    // merchant gold 40 + 12 = 52
    expect(r.dungeon.rooms.R02.occupants[0].inventory.find(i => i.id === 'gold')?.qty).toBe(52);
    // merchant no longer has the lantern
    expect(r.dungeon.rooms.R02.occupants[0].inventory.some(i => i.id === 'iron_lantern')).toBe(false);
  });
});

describe('applyCommands — purity & bookkeeping', () => {
  it('never mutates its input', () => {
    const input = base();
    const snapshot = structuredClone(input);
    applyCommands(input, [cmd('set', 'player.hp.cur', [8, 1]), cmd('unset', 'rooms.R01')]);
    expect(input).toEqual(snapshot);
  });

  it('clears delta_log at the start of the turn by default', () => {
    const d = DungeonSchema.parse({ delta_log: ['stale'], player: { hp: { cur: 8, max: 10 } } });
    const r = applyCommands(d, [cmd('add', 'player.hp.cur', [-1])]);
    expect(r.delta_log).not.toContain('stale');
    const kept = applyCommands(d, [cmd('add', 'player.hp.cur', [-1])], { clearDeltaLog: false });
    expect(kept.delta_log).toContain('stale');
  });

  it('routes blocked/desync notes to the injected warn callback', () => {
    const warns: string[] = [];
    applyCommands(base(), [cmd('unset', 'rooms.R01'), cmd('set', 'player.hp.cur', [999, 1])], {
      warn: m => warns.push(m),
    });
    expect(warns.some(w => w.startsWith('[BLOCKED]'))).toBe(true);
    expect(warns.some(w => w.startsWith('[DESYNC]'))).toBe(true);
  });
});

describe('invariant 4 — old-value confirmation', () => {
  it('applies a set whose claimed old value matches, no desync', () => {
    const r = applyCommands(base(), [cmd('set', 'player.hp.cur', [8, 5], 'hit')]);
    expect(r.dungeon.player.hp.cur).toBe(5);
    expect(r.desync).toHaveLength(0);
    expect(r.delta_log.some(l => l.includes('player.hp.cur'))).toBe(true);
  });

  it('flags desync on mismatch but still applies the new value', () => {
    const r = applyCommands(base(), [cmd('set', 'player.hp.cur', [3, 5])]);
    expect(r.dungeon.player.hp.cur).toBe(5);
    expect(r.desync).toHaveLength(1);
  });
});

describe('invariant 3 — numeric bounds', () => {
  it('clamps hp.cur to [0, max] via add', () => {
    expect(applyCommands(base(), [cmd('add', 'player.hp.cur', [-100])]).dungeon.player.hp.cur).toBe(0);
  });
  it('clamps hp.cur to max via set', () => {
    expect(applyCommands(base(), [cmd('set', 'player.hp.cur', [8, 999])]).dungeon.player.hp.cur).toBe(10);
  });
  it('clamps combat mob hp_cur', () => {
    const d = DungeonSchema.parse({
      combat: { active: true, mobs: [{ id: 'm1', type: 'rat', name: 'Rat', hp_cur: 5, hp_max: 6 }] },
    });
    const r = applyCommands(d, [cmd('add', 'combat.mobs[0].hp_cur', [-99])]);
    expect(r.dungeon.combat.mobs[0].hp_cur).toBe(0);
  });
  it('blocks add on a non-numeric target', () => {
    expect(applyCommands(base(), [cmd('add', 'player.name', [1])]).blocked).toHaveLength(1);
  });
  it('initialises a missing numeric path to 0 (first use-based mark)', () => {
    const r = applyCommands(emptyDungeon(), [cmd('add', 'player.skills.lockpicking.marks', [1], 'first use')]);
    expect(r.blocked).toHaveLength(0);
    expect(r.dungeon.player.skills.lockpicking.marks).toBe(1);
  });
  it('clamps mob hp_cur to 0 on overkill via set, and via add', () => {
    const base = emptyDungeon();
    base.combat.active = true;
    base.combat.mobs = [{ id: 'm1', type: 'x', name: 'x', hp_cur: 8, hp_max: 8, status: '', pos: 'near' }] as any;
    const overkill = applyCommands(base, [cmd('set', 'combat.mobs.0.hp_cur', [8, -3], 'overkill')]);
    expect(overkill.dungeon.combat.mobs[0].hp_cur).toBe(0);
    const hit = applyCommands(base, [cmd('add', 'combat.mobs.0.hp_cur', [-5], 'hit')]);
    expect(hit.dungeon.combat.mobs[0].hp_cur).toBe(3);
  });
});

describe('invariant 1 — topology lock', () => {
  it('adds a new exit and auto-writes the reciprocal edge', () => {
    const r = applyCommands(base(), [cmd('set', 'rooms.R01.exits.east', [null, { to: 'R02', type: 'open' }])]);
    expect(r.blocked).toHaveLength(0);
    expect(r.dungeon.rooms.R01.exits.east).toMatchObject({ to: 'R02', type: 'open' });
    expect(r.dungeon.rooms.R02.exits.west).toMatchObject({ to: 'R01', type: 'open' });
  });

  it('does not flag a desync when adding a new path (claimed null vs stored undefined)', () => {
    const r = applyCommands(base(), [cmd('set', 'rooms.R01.exits.east', [null, { to: 'R02', type: 'open' }])]);
    expect(r.desync).toHaveLength(0);
  });

  it('mirrors stairs type on the reciprocal edge', () => {
    const r = applyCommands(base(), [cmd('set', 'rooms.R01.exits.down', [null, { to: 'R02', type: 'stairs_down' }])]);
    expect(r.dungeon.rooms.R02.exits.up).toMatchObject({ to: 'R01', type: 'stairs_up' });
  });

  it('does not auto-link when the target room does not exist yet', () => {
    const r = applyCommands(base(), [cmd('set', 'rooms.R01.exits.east', [null, { to: 'R99', type: 'open' }])]);
    expect(r.dungeon.rooms.R99).toBeUndefined();
    expect(r.dungeon.rooms.R01.exits.east).toBeDefined();
  });

  it('blocks redirecting/replacing an existing exit', () => {
    const r = applyCommands(base(), [cmd('set', 'rooms.R01.exits.north', [null, { to: 'R03', type: 'open' }])]);
    expect(r.blocked).toHaveLength(1);
    expect(r.dungeon.rooms.R01.exits.north.to).toBe('R02');
  });

  it('discovers an unexplored exit (to:null → room id) and auto-writes the reciprocal', () => {
    const d = DungeonSchema.parse({
      rooms: { R01: { id: 'R01', name: 'Entry', exits: { south: { to: null, type: 'open' } } } },
    });
    // Player goes south: create the new room, then fill in the unexplored exit's destination.
    const r = applyCommands(d, [
      cmd('assign', 'rooms.R02', [{ id: 'R02', name: 'Hall', exits: {} }]),
      cmd('set', 'rooms.R01.exits.south.to', [null, 'R02'], 'discovered south'),
    ]);
    expect(r.blocked).toEqual([]);
    expect(r.dungeon.rooms.R01.exits.south.to).toBe('R02');
    expect(r.dungeon.rooms.R02.exits.north).toMatchObject({ to: 'R01', type: 'open' }); // reciprocal
  });

  it('blocks editing exit.to and exit.type, allows exit.state', () => {
    expect(applyCommands(base(), [cmd('set', 'rooms.R01.exits.north.to', ['R02', 'R09'])]).blocked).toHaveLength(1);
    expect(applyCommands(base(), [cmd('set', 'rooms.R01.exits.north.type', ['door', 'open'])]).blocked).toHaveLength(1);
    const ok = applyCommands(base(), [cmd('set', 'rooms.R01.exits.north.state', ['locked', 'open'], 'picked')]);
    expect(ok.blocked).toHaveLength(0);
    expect(ok.dungeon.rooms.R01.exits.north.state).toBe('open');
  });

  it('blocks deleting an exit', () => {
    expect(applyCommands(base(), [cmd('unset', 'rooms.R01.exits.north')]).blocked).toHaveLength(1);
    expect(applyCommands(base(), [cmd('delete', 'rooms.R01.exits.north')]).blocked).toHaveLength(1);
  });
});

describe('invariant 5 — append-only rooms & bestiary', () => {
  it('blocks mutating an immutable field of an existing room', () => {
    const r = applyCommands(base(), [cmd('set', 'rooms.R01.name', ['Entry', 'Foyer'])]);
    expect(r.blocked).toHaveLength(1);
    expect(r.dungeon.rooms.R01.name).toBe('Entry');
  });
  it('allows whitelisted room subfields (visited, contents)', () => {
    expect(applyCommands(base(), [cmd('set', 'rooms.R01.visited', [true, true])]).blocked).toHaveLength(0);
    expect(
      applyCommands(base(), [cmd('insert', 'rooms.R01.contents', [{ id: 'gem', name: 'Gem', kind: 'item' }])]).dungeon
        .rooms.R01.contents,
    ).toHaveLength(1);
  });
  it('allows appending a new room, blocks deleting one', () => {
    const r = applyCommands(base(), [cmd('set', 'rooms.R03', [null, { id: 'R03', name: 'Crypt' }])]);
    expect(r.blocked).toHaveLength(0);
    expect(r.dungeon.rooms.R03.name).toBe('Crypt');
    expect(applyCommands(base(), [cmd('unset', 'rooms.R01')]).blocked).toHaveLength(1);
  });
  it('enforces bestiary immutability but allows new entries', () => {
    const d = DungeonSchema.parse({ bestiary: { drowned: { sprite_fragment: 'x', hp_base: 8, defense: 11 } } });
    expect(applyCommands(d, [cmd('set', 'bestiary.drowned.hp_base', [8, 99])]).blocked).toHaveLength(1);
    expect(
      applyCommands(d, [cmd('set', 'bestiary.rat', [null, { sprite_fragment: 'y', hp_base: 3, defense: 9 }])]).blocked,
    ).toHaveLength(0);
  });
});

describe('invariant 2 — inventory legality', () => {
  it('decrements a stack and splices when it hits zero', () => {
    const r1 = applyCommands(base(), [cmd('remove', 'inventory', ['torch'], 'burned one')]);
    expect(r1.dungeon.inventory.find(i => i.id === 'torch')?.qty).toBe(1);
    const r2 = applyCommands(base(), [cmd('remove', 'inventory', ['key'])]);
    expect(r2.dungeon.inventory.find(i => i.id === 'key')).toBeUndefined();
  });
  it('blocks removing an item that is not present', () => {
    expect(applyCommands(base(), [cmd('remove', 'inventory', ['sword'])]).blocked).toHaveLength(1);
  });
  it('blocks removing more than the held quantity', () => {
    expect(applyCommands(base(), [cmd('remove', 'inventory', ['key', 5])]).blocked).toHaveLength(1);
  });
  // Regression: conditions/effects key off `name`, not `id` (matching resolvePath). A spell
  // wearing off — `_.remove('player.conditions', 'Shield')` — must succeed, not BLOCK.
  it('removes a condition by name (not id)', () => {
    const d = DungeonSchema.parse({
      player: {
        conditions: [
          { name: 'Shield', ticks: 4 },
          { name: 'Blessed', ticks: null },
        ],
      },
    });
    const r = applyCommands(d, [cmd('remove', 'player.conditions', ['Shield'], 'spell expired')]);
    expect(r.blocked).toHaveLength(0);
    expect(r.dungeon.player.conditions.map(c => c.name)).toEqual(['Blessed']);
  });
});

describe('other verbs', () => {
  it('unsets a non-protected path (id-resolved)', () => {
    const r = applyCommands(base(), [cmd('unset', 'inventory.key.notes', [], 'clear note')]);
    expect(r.dungeon.inventory.find(i => i.id === 'key')!.notes).toBeUndefined();
    expect(r.blocked).toHaveLength(0);
  });
});

describe('light economy (script-owned) + move', () => {
  const lit = () =>
    DungeonSchema.parse({
      meta: { turn: 0 },
      player: { location: 'R01' },
      inventory: [
        { id: 'torch_1', name: 'Torch', fuel: 60, lit: true },
        { id: 'torch_2', name: 'Torch', fuel: 60, lit: false },
      ],
      rooms: { R01: { id: 'R01', name: 'Cell', contents: [] } },
    });

  it('derives `light` from the lit carried torch (model never writes light)', () => {
    const r = applyCommands(lit(), [cmd('add', 'meta.turn', [1])]);
    expect(r.dungeon.light).toEqual({ source: 'Torch', ticks_remaining: 59 }); // burned 1 tick
  });

  it('burns fuel by the turn-delta, including a time-skip', () => {
    const r = applyCommands(lit(), [cmd('add', 'meta.turn', [10])]);
    expect(r.dungeon.inventory.find(i => i.id === 'torch_1')!.fuel).toBe(50);
  });

  it('snuffing (lit→false) goes dark; relighting resumes from frozen fuel', () => {
    const snuffed = applyCommands(lit(), [
      cmd('set', 'inventory.torch_1.lit', [true, false]),
      cmd('add', 'meta.turn', [1]),
    ]);
    expect(snuffed.dungeon.light).toBeNull(); // genuinely dark
    expect(snuffed.dungeon.inventory.find(i => i.id === 'torch_1')!.fuel).toBe(60); // frozen, not ticked
    const relit = applyCommands(snuffed.dungeon, [
      cmd('set', 'inventory.torch_1.lit', [false, true]),
      cmd('add', 'meta.turn', [1]),
    ]);
    expect(relit.dungeon.light).toEqual({ source: 'Torch', ticks_remaining: 59 });
  });

  it('a torch that burns to 0 is spent and removed, and the scene goes dark', () => {
    const d = DungeonSchema.parse({
      meta: { turn: 0 },
      player: { location: 'R01' },
      inventory: [{ id: 'torch_1', name: 'Torch', fuel: 3, lit: true }],
      rooms: { R01: { id: 'R01', name: 'Cell', contents: [] } },
    });
    const r = applyCommands(d, [cmd('add', 'meta.turn', [5])]);
    expect(r.dungeon.inventory).toHaveLength(0);
    expect(r.dungeon.light).toBeNull();
  });

  it('move relocates a lit torch to the room floor, fuel intact, and it still lights the room', () => {
    const r = applyCommands(lit(), [
      cmd('move', 'inventory.torch_1', ['rooms.R01.contents'], 'set it down'),
      cmd('add', 'meta.turn', [1]),
    ]);
    expect(r.dungeon.inventory.find(i => i.id === 'torch_1')).toBeUndefined(); // left the pack
    const onFloor = r.dungeon.rooms.R01.contents.find(i => i.id === 'torch_1')!;
    expect(onFloor.lit).toBe(true);
    expect(onFloor.fuel).toBe(59); // still burning on the floor
    expect(r.dungeon.light).toEqual({ source: 'Torch', ticks_remaining: 59 }); // lights the room you're in
  });

  it('move un-equips the object and blocks a non-array destination', () => {
    const d = DungeonSchema.parse({
      player: { location: 'R01' },
      inventory: [{ id: 'mace', name: 'Mace', equipped: true }],
      rooms: { R01: { id: 'R01', name: 'Cell', contents: [] } },
    });
    const ok = applyCommands(d, [cmd('move', 'inventory.mace', ['rooms.R01.contents'])]);
    expect(ok.dungeon.rooms.R01.contents.find(i => i.id === 'mace')!.equipped).toBe(false);
    const bad = applyCommands(d, [cmd('move', 'inventory.mace', ['rooms.R01'])]);
    expect(bad.blocked).toHaveLength(1); // destination is not an array
  });
});

describe('skill rank-up rollover (script-owned)', () => {
  // marks_needed = 3 + 2*rank → rank 0:3, 1:5, 2:7, 3:9, 4:11, 5:13.
  const withSkills = (skills: Record<string, { rank?: number; marks?: number; marks_needed?: number }>) =>
    DungeonSchema.parse({ player: { skills } });
  const skill = (r: ReturnType<typeof applyCommands>, name: string) => r.dungeon.player.skills[name];

  it('leaves a skill below its threshold untouched', () => {
    const r = applyCommands(withSkills({ melee: { rank: 1, marks: 4, marks_needed: 5 } }), []);
    expect(skill(r, 'melee')).toEqual({ rank: 1, marks: 4, marks_needed: 5 });
  });

  it('ranks up and rolls the excess to 0 when exactly at threshold', () => {
    const r = applyCommands(withSkills({ melee: { rank: 1, marks: 5, marks_needed: 5 } }), []);
    expect(skill(r, 'melee')).toEqual({ rank: 2, marks: 0, marks_needed: 7 });
  });

  it('carries the excess marks over a rank-up', () => {
    const r = applyCommands(withSkills({ melee: { rank: 1, marks: 6, marks_needed: 5 } }), []);
    expect(skill(r, 'melee')).toEqual({ rank: 2, marks: 1, marks_needed: 7 });
  });

  it('chains multiple rank-ups in a single pass (3→r1, 5→r2, 7→r3)', () => {
    const r = applyCommands(withSkills({ melee: { rank: 0, marks: 20, marks_needed: 3 } }), []);
    expect(skill(r, 'melee')).toEqual({ rank: 3, marks: 5, marks_needed: 9 }); // 20-3-5-7=5, 5<9
  });

  it('caps at rank 5 and clamps marks to 13/13, terminating cleanly', () => {
    const r = applyCommands(withSkills({ melee: { rank: 4, marks: 100, marks_needed: 11 } }), []);
    expect(skill(r, 'melee')).toEqual({ rank: 5, marks: 13, marks_needed: 13 });
  });

  it('is idempotent — a second pass over settled skills changes nothing', () => {
    const r1 = applyCommands(withSkills({ melee: { rank: 1, marks: 6, marks_needed: 5 } }), []);
    const r2 = applyCommands(r1.dungeon, []);
    expect(r2.dungeon.player.skills).toEqual(r1.dungeon.player.skills);
  });

  it('rolls each skill independently in one pass', () => {
    const r = applyCommands(
      withSkills({
        melee: { rank: 1, marks: 5, marks_needed: 5 }, // → rank 2, 0/7
        stealth: { rank: 0, marks: 1, marks_needed: 3 }, // unchanged
      }),
      [],
    );
    expect(skill(r, 'melee')).toEqual({ rank: 2, marks: 0, marks_needed: 7 });
    expect(skill(r, 'stealth')).toEqual({ rank: 0, marks: 1, marks_needed: 3 });
  });

  it('composes with the model add: a mark that crosses the threshold ranks up the same turn', () => {
    const d = withSkills({ melee: { rank: 1, marks: 4, marks_needed: 5 } });
    const r = applyCommands(d, [cmd('add', 'player.skills.melee.marks', [1], 'a telling blow')]);
    expect(skill(r, 'melee')).toEqual({ rank: 2, marks: 0, marks_needed: 7 });
    expect(r.delta_log.some(l => /rank up: melee/.test(l))).toBe(true);
  });

  it('tolerates an ad-hoc skill created by add (no rank/marks_needed): treats it as rank 0', () => {
    const r = applyCommands(emptyDungeon(), [cmd('add', 'player.skills.lockpicking.marks', [1], 'first use')]);
    expect(r.blocked).toHaveLength(0);
    expect(skill(r, 'lockpicking')).toEqual({ rank: 0, marks: 1, marks_needed: 3 });
  });
});

describe('move with a count (partial take/drop, script-owned conservation)', () => {
  const stocked = () =>
    DungeonSchema.parse({
      player: { location: 'R01' },
      inventory: [],
      rooms: {
        R01: { id: 'R01', name: 'Storeroom', contents: [{ id: 'clay_jar', name: 'Clay Jar', qty: 3 }] },
      },
    });

  it('takes N of a stack: source decrements, destination gets exactly N (total conserved)', () => {
    const r = applyCommands(stocked(), [cmd('move', 'rooms.R01.contents.clay_jar', ['inventory', 1])]);
    expect(r.dungeon.rooms.R01.contents.find(i => i.id === 'clay_jar')!.qty).toBe(2); // 3 - 1
    expect(r.dungeon.inventory.find(i => i.id === 'clay_jar')!.qty).toBe(1);
    // conservation: 2 in room + 1 in pack = the original 3, never inflated to 4
    expect(r.dungeon.rooms.R01.contents.find(i => i.id === 'clay_jar')!.qty + r.dungeon.inventory[0].qty).toBe(3);
  });

  it('a second partial take MERGES into the existing pack stack (no duplicate id)', () => {
    const once = applyCommands(stocked(), [cmd('move', 'rooms.R01.contents.clay_jar', ['inventory', 1])]);
    const twice = applyCommands(once.dungeon, [cmd('move', 'rooms.R01.contents.clay_jar', ['inventory', 1])]);
    expect(twice.dungeon.inventory.filter(i => i.id === 'clay_jar')).toHaveLength(1); // merged, not duped
    expect(twice.dungeon.inventory.find(i => i.id === 'clay_jar')!.qty).toBe(2);
    expect(twice.dungeon.rooms.R01.contents.find(i => i.id === 'clay_jar')!.qty).toBe(1);
  });

  it('a count >= the stack moves the whole object (source entry removed)', () => {
    const r = applyCommands(stocked(), [cmd('move', 'rooms.R01.contents.clay_jar', ['inventory', 3])]);
    expect(r.dungeon.rooms.R01.contents.find(i => i.id === 'clay_jar')).toBeUndefined();
    expect(r.dungeon.inventory.find(i => i.id === 'clay_jar')!.qty).toBe(3);
  });

  it('blocks a count of 0 or above the stack (never over-moves or inflates)', () => {
    const zero = applyCommands(stocked(), [cmd('move', 'rooms.R01.contents.clay_jar', ['inventory', 0])]);
    expect(zero.blocked).toHaveLength(1);
    expect(zero.dungeon.inventory).toHaveLength(0); // nothing moved
    const over = applyCommands(stocked(), [cmd('move', 'rooms.R01.contents.clay_jar', ['inventory', 5])]);
    expect(over.blocked).toHaveLength(1);
    expect(over.dungeon.rooms.R01.contents.find(i => i.id === 'clay_jar')!.qty).toBe(3); // untouched
  });

  it('a count is ignored for a light source — the whole lit torch moves with fuel intact', () => {
    const d = DungeonSchema.parse({
      player: { location: 'R01' },
      inventory: [{ id: 'torch_1', name: 'Torch', fuel: 40, lit: true }],
      rooms: { R01: { id: 'R01', name: 'Cell', contents: [] } },
    });
    const r = applyCommands(d, [cmd('move', 'inventory.torch_1', ['rooms.R01.contents', 1])]);
    expect(r.dungeon.inventory.find(i => i.id === 'torch_1')).toBeUndefined(); // whole torch left
    const onFloor = r.dungeon.rooms.R01.contents.find(i => i.id === 'torch_1')!;
    expect(onFloor.lit).toBe(true);
    expect(onFloor.fuel).toBe(40); // not split, fuel intact
  });
});

describe('ambient room light (script-owned)', () => {
  const ambient = (light = 'a shaft of pale daylight') =>
    DungeonSchema.parse({
      meta: { turn: 0 },
      player: { location: 'R01' },
      inventory: [],
      rooms: { R01: { id: 'R01', name: 'Threshold', contents: [], ambient_light: light } },
    });

  it('lights the room with no torch and no ticks (null = fuel-less)', () => {
    const r = applyCommands(ambient(), [cmd('add', 'meta.turn', [1])]);
    expect(r.dungeon.light).toEqual({ source: 'a shaft of pale daylight', ticks_remaining: null });
  });

  it('never counts down across a time-skip', () => {
    const r = applyCommands(ambient(), [cmd('add', 'meta.turn', [50])]);
    expect(r.dungeon.light).toEqual({ source: 'a shaft of pale daylight', ticks_remaining: null });
  });

  it('an empty ambient_light string is an ordinary dark room', () => {
    const r = applyCommands(ambient(''), [cmd('add', 'meta.turn', [1])]);
    expect(r.dungeon.light).toBeNull();
  });

  it('a carried lit torch (with fuel/ticks) takes precedence over ambient light', () => {
    const d = DungeonSchema.parse({
      meta: { turn: 0 },
      player: { location: 'R01' },
      inventory: [{ id: 'torch_1', name: 'Torch', fuel: 60, lit: true }],
      rooms: { R01: { id: 'R01', name: 'Threshold', contents: [], ambient_light: 'lava glow' } },
    });
    const r = applyCommands(d, [cmd('add', 'meta.turn', [1])]);
    expect(r.dungeon.light).toEqual({ source: 'Torch', ticks_remaining: 59 });
  });
});

describe('death resolution (script-owned corpses)', () => {
  const fight = (status = '') =>
    DungeonSchema.parse({
      player: { location: 'R01' },
      rooms: { R01: { id: 'R01', name: 'Crypt', contents: [] } },
      combat: {
        active: true,
        mobs: [
          { id: 'goblin_1', type: 'goblin', name: 'Goblin', hp_cur: 0, hp_max: 8, status },
          { id: 'goblin_2', type: 'goblin', name: 'Goblin', hp_cur: 5, hp_max: 8 },
        ],
      },
    });

  it("a mob marked status:'dead' becomes a corpse in the current room and leaves combat", () => {
    const r = applyCommands(fight(), [cmd('set', 'combat.mobs.goblin_1.status', ['', 'dead'])]);
    expect(r.dungeon.combat.mobs.map(m => m.id)).toEqual(['goblin_2']); // dead mob removed
    const corpse = r.dungeon.rooms.R01.contents.find(c => c.id === 'goblin_1_corpse')!;
    expect(corpse).toBeDefined();
    expect(corpse.kind).toBe('corpse');
    expect(corpse.name).toBe('Goblin corpse');
  });

  it('the fresh corpse carries no enumerated loot (lazy reveal at search time)', () => {
    const r = applyCommands(fight(), [cmd('set', 'combat.mobs.goblin_1.status', ['', 'dead'])]);
    const corpse = r.dungeon.rooms.R01.contents.find(c => c.id === 'goblin_1_corpse')!;
    expect(corpse.notes).toBe('');
    expect(r.dungeon.rooms.R01.contents).toHaveLength(1); // only the body, nothing else
  });

  it('fleeing/despawn via _.remove leaves NO corpse', () => {
    const r = applyCommands(fight(), [cmd('remove', 'combat.mobs', ['goblin_1'])]);
    expect(r.dungeon.combat.mobs.map(m => m.id)).toEqual(['goblin_2']);
    expect(r.dungeon.rooms.R01.contents).toHaveLength(0); // no body — it fled
  });

  it('is idempotent — re-applying does not duplicate the corpse', () => {
    const once = applyCommands(fight(), [cmd('set', 'combat.mobs.goblin_1.status', ['', 'dead'])]);
    // Re-introduce a same-id dead mob; the existing corpse must not be duplicated.
    const seeded = DungeonSchema.parse({
      ...once.dungeon,
      combat: {
        active: true,
        mobs: [{ id: 'goblin_1', type: 'goblin', name: 'Goblin', hp_cur: 0, hp_max: 8, status: 'dead' }],
      },
    });
    const twice = applyCommands(seeded, []);
    expect(twice.dungeon.rooms.R01.contents.filter(c => c.id === 'goblin_1_corpse')).toHaveLength(1);
  });
});

describe('applyCommands — faction standing (the §13 cartridge home)', () => {
  it('_.add initialises a missing faction from 0 (no seeding step to forget)', () => {
    const r = applyCommands(emptyDungeon(), [cmd('add', 'factions.deep_dwarves', [1], 'guided a lost dwarf home')]);
    expect(r.dungeon.factions.deep_dwarves).toBe(1);
    expect(r.blocked).toEqual([]);
  });

  it('clamps standing to [-5, +5] on add, both bounds', () => {
    const d = DungeonSchema.parse({ factions: { deep_dwarves: 4, gravemaw_goblins: -4 } });
    const r = applyCommands(d, [
      cmd('add', 'factions.deep_dwarves', [10]),
      cmd('add', 'factions.gravemaw_goblins', [-10]),
    ]);
    expect(r.dungeon.factions.deep_dwarves).toBe(5);
    expect(r.dungeon.factions.gravemaw_goblins).toBe(-5);
  });

  it('clamps standing on set too', () => {
    const r = applyCommands(emptyDungeon(), [cmd('set', 'factions.deep_dwarves', [null, 9])]);
    expect(r.dungeon.factions.deep_dwarves).toBe(5);
  });

  it('does not clamp unrelated numeric adds', () => {
    const r = applyCommands(emptyDungeon(), [cmd('add', 'meta.turn', [10])]);
    expect(r.dungeon.meta.turn).toBe(10);
  });
});

// Regression cluster from the occupants live-test: one natural model emission — create a room with
// a partial `_.assign`, then populate + link it in the same block — exposed (1) inserts degrading
// to bare-object sets, (2) new rooms missing `depth` (off the automap), (3) reciprocal back-links
// never written when the target had a `to:null` stub.
describe('applyCommands — partial-assign room creation, depth stamp, reciprocal stub link', () => {
  const seed = () =>
    DungeonSchema.parse({
      player: { hp: { cur: 8, max: 10 }, location: 'R03' },
      rooms: {
        R03: {
          id: 'R03',
          name: 'Chapel',
          depth: 2,
          exits: { east: { to: null, type: 'archway', state: 'open', category: 'spatial' } },
        },
      },
    });

  it('backfills schema defaults when a partial _.assign creates a room', () => {
    const r = applyCommands(seed(), [
      cmd('assign', 'rooms.R04', [
        { id: 'R04', name: 'Goblin Nest', descr: 'a den', exits: { west: { to: null, type: 'archway' } }, visited: true },
      ]),
    ]);
    const R04 = r.dungeon.rooms.R04;
    expect(Array.isArray(R04.occupants)).toBe(true);
    expect(R04.occupants).toEqual([]);
    expect(R04.region).toBe('');
    expect(R04.ambient_light).toBe('');
    expect(R04.exits.west.category).toBe('spatial'); // nested exit defaults too
    expect(r.blocked).toEqual([]);
  });

  it('inserts a figure into a room created in the SAME block — array is created, not clobbered', () => {
    const r = applyCommands(seed(), [
      cmd('assign', 'rooms.R04', [{ id: 'R04', name: 'Goblin Nest', exits: { west: { to: null, type: 'archway' } } }]),
      cmd('insert', 'rooms.R04.occupants', [
        { id: 'goblin_scav_1', type: 'goblin', name: 'Starved Goblin', role: 'monster', disposition: 'hostile' },
      ]),
    ]);
    const occ = r.dungeon.rooms.R04.occupants;
    expect(Array.isArray(occ)).toBe(true); // NOT a bare object (the live bug)
    expect(occ).toHaveLength(1);
    expect(occ[0].id).toBe('goblin_scav_1');
    expect(occ[0].inventory).toEqual([]); // occupant defaulted through OccupantSchema
    expect(occ[0].hp_cur).toBeNull();
    expect(r.blocked).toEqual([]);
  });

  it('stamps a spatial-discovered room at the SAME depth as its source', () => {
    const r = applyCommands(seed(), [
      cmd('assign', 'rooms.R04', [{ id: 'R04', name: 'Nest', exits: { west: { to: null, type: 'archway' } } }]),
      cmd('set', 'rooms.R03.exits.east.to', [null, 'R04']),
    ]);
    expect(r.dungeon.rooms.R04.depth).toBe(2); // source R03 is depth 2
    expect(r.dungeon.rooms.R03.exits.east.to).toBe('R04');
  });

  it('links an existing null-stub reciprocal on discovery (no half-linked graph)', () => {
    const r = applyCommands(seed(), [
      cmd('assign', 'rooms.R04', [{ id: 'R04', name: 'Nest', exits: { west: { to: null, type: 'archway' } } }]),
      cmd('set', 'rooms.R03.exits.east.to', [null, 'R04']),
    ]);
    expect(r.dungeon.rooms.R04.exits.west.to).toBe('R03'); // stub linked back, type preserved
    expect(r.dungeon.rooms.R04.exits.west.type).toBe('archway');
  });

  it('steps depth +1 on a downward vertical exit and -1 on an upward one', () => {
    const down = DungeonSchema.parse({
      player: { location: 'R03' },
      rooms: { R03: { id: 'R03', name: 'Landing', depth: 2, exits: { down: { to: null, type: 'stairs_down', category: 'vertical' } } } },
    });
    const rd = applyCommands(down, [
      cmd('assign', 'rooms.R05', [{ id: 'R05', name: 'Lower' }]),
      cmd('set', 'rooms.R03.exits.down.to', [null, 'R05']),
    ]);
    expect(rd.dungeon.rooms.R05.depth).toBe(3);

    const up = DungeonSchema.parse({
      player: { location: 'R03' },
      rooms: { R03: { id: 'R03', name: 'Landing', depth: 3, exits: { up: { to: null, type: 'stairs_up', category: 'vertical' } } } },
    });
    const ru = applyCommands(up, [
      cmd('assign', 'rooms.R00', [{ id: 'R00', name: 'Upper' }]),
      cmd('set', 'rooms.R03.exits.up.to', [null, 'R00']),
    ]);
    expect(ru.dungeon.rooms.R00.depth).toBe(2); // 3 - 1
  });

  it('does not infer depth across a portal (leaves the schema default)', () => {
    const seedP = DungeonSchema.parse({
      player: { location: 'R03' },
      rooms: { R03: { id: 'R03', name: 'Circle', depth: 4, exits: { enter: { to: null, type: 'archway', category: 'portal' } } } },
    });
    const r = applyCommands(seedP, [
      cmd('assign', 'rooms.R09', [{ id: 'R09', name: 'Elsewhere' }]),
      cmd('set', 'rooms.R03.exits.enter.to', [null, 'R09']),
    ]);
    expect(r.dungeon.rooms.R09.depth).toBe(1); // schema default, NOT 4 — portals cross depths
  });

  it('blocks an insert into a non-array scalar instead of corrupting it', () => {
    const r = applyCommands(seed(), [cmd('insert', 'player.name', [{ id: 'x' }])]);
    expect(r.blocked).toHaveLength(1);
    expect(r.dungeon.player.name).toBe('Adventurer'); // untouched
  });
});

// Wound-persistence via the FLIGHT path (occupants live-test, poke 3): a figure that promotes,
// takes a wound, then FLEES (status:'fled') rather than being `remove`d must carry that wound back
// onto its home occupant — else re-engaging resets it to full. applyFlights used to skip an
// already-present occupant entirely (wound + fled-status lost).
describe('applyCommands — fled promoted-occupant carries its wound home', () => {
  const withGoblin = (occHp: { hp_cur: number | null; hp_max: number | null; status?: string }) =>
    DungeonSchema.parse({
      player: { location: 'R04' },
      rooms: {
        R04: {
          id: 'R04',
          name: 'Burrow',
          depth: 1,
          occupants: [
            {
              id: 'goblin_scav_1',
              name: 'starved goblin',
              role: 'monster',
              disposition: 'hostile',
              type: 'goblin',
              hp_cur: occHp.hp_cur,
              hp_max: occHp.hp_max,
              status: occHp.status ?? '',
            },
          ],
        },
      },
      combat: { active: false, mobs: [] },
    });

  it('writes the wound + fled-here status back onto the existing occupant on flight', () => {
    const r = applyCommands(withGoblin({ hp_cur: null, hp_max: null }), [
      cmd('insert', 'combat.mobs', [
        { id: 'goblin_scav_1', type: 'goblin', name: 'starved goblin', hp_cur: 8, hp_max: 8, status: '', pos: 'near' },
      ]),
      cmd('add', 'combat.mobs.goblin_scav_1.hp_cur', [-7]),
      cmd('set', 'combat.mobs.goblin_scav_1.status', ['', 'fled']),
      cmd('set', 'combat.active', [true, false]),
    ]);
    expect(r.dungeon.combat.mobs).toHaveLength(0); // left combat
    const occs = r.dungeon.rooms.R04.occupants;
    expect(occs).toHaveLength(1); // NOT duplicated
    expect(occs[0].hp_cur).toBe(1); // the wound (was null before the fix)
    expect(occs[0].hp_max).toBe(8);
    expect(occs[0].status).toBe('fled here');
  });

  it('re-engaging a fled occupant starts it at the carried wound, not full', () => {
    const r = applyCommands(withGoblin({ hp_cur: 1, hp_max: 8, status: 'fled here' }), [
      cmd('insert', 'combat.mobs', [
        { id: 'goblin_scav_1', type: 'goblin', name: 'starved goblin', hp_cur: 8, hp_max: 8, status: '', pos: 'near' },
      ]),
    ]);
    const mob = r.dungeon.combat.mobs.find(m => m.id === 'goblin_scav_1')!;
    expect(mob.hp_cur).toBe(1); // occupant wound WON over the model's re-rolled 8
    expect(mob.hp_max).toBe(8);
  });
});
