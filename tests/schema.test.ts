import { describe, expect, it } from 'vitest';
import { DungeonSchema, SCHEMA_VERSION, emptyDungeon } from '../src/schema.js';

describe('DungeonSchema (M1)', () => {
  it('produces a fully-defaulted valid tree from {}', () => {
    const d = emptyDungeon();
    expect(d.meta.turn).toBe(0);
    expect(d.meta.schema_version).toBe('2.0');
    expect(d.meta.schema_version).toBe(SCHEMA_VERSION); // emptyDungeon carries the current version (§2.3)
    expect(d.player.hp).toEqual({ cur: 10, max: 10 });
    expect(d.player.location).toBe('R01');
    expect(d.rooms).toEqual({});
    expect(d.combat.active).toBe(false);
    expect(d.delta_log).toEqual([]);
    expect(d.light).toBeNull();
  });

  it('applies room and exit defaults on partial input', () => {
    const d = DungeonSchema.parse({
      rooms: { R01: { id: 'R01', name: 'Entry', exits: { north: { to: 'R02', type: 'door' } } } },
    });
    const r = d.rooms.R01;
    expect(r.visited).toBe(true);
    expect(r.contents).toEqual([]);
    expect(r.effects).toEqual([]);
    // M6 forward-compat defaults: a bare exit grid-walks as before and reveals nothing.
    expect(r.exits.north).toEqual({
      to: 'R02',
      type: 'door',
      state: 'open',
      category: 'spatial',
      lock: 'none',
      lock_revealed: false,
    });
  });

  it('stamps the M6 forward-compat defaults (room depth, exit category/lock)', () => {
    const d = DungeonSchema.parse({
      rooms: { R01: { id: 'R01', name: 'Entry', exits: { north: { to: 'R02', type: 'door' } } } },
    });
    expect(d.rooms.R01.depth).toBe(1);
    expect(d.rooms.R01.exits.north.category).toBe('spatial');
    expect(d.rooms.R01.exits.north.lock).toBe('none');
    expect(d.rooms.R01.exits.north.lock_revealed).toBe(false);
  });

  it('accepts an undiscovered exit (to: null) and defaults a missing to to null', () => {
    const d = DungeonSchema.parse({
      rooms: {
        R01: { id: 'R01', name: 'x', exits: { south: { to: null, type: 'open' }, east: { type: 'door' } } },
      },
    });
    expect(d.rooms.R01.exits.south.to).toBeNull();
    expect(d.rooms.R01.exits.east.to).toBeNull(); // omitted → unexplored
  });

  it('validates an exit with category:portal and a discovered lock', () => {
    const parsed = DungeonSchema.safeParse({
      rooms: {
        R01: {
          id: 'R01',
          name: 'Sanctum',
          depth: 2,
          exits: {
            enter: { to: 'R09', type: 'archway', category: 'portal', lock: 'magical', lock_revealed: true },
          },
        },
      },
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      const e = parsed.data.rooms.R01.exits.enter;
      expect(e.category).toBe('portal');
      expect(e.lock).toBe('magical');
      expect(e.lock_revealed).toBe(true);
      expect(parsed.data.rooms.R01.depth).toBe(2);
    }
  });

  it('rejects an unknown exit category', () => {
    const bad = DungeonSchema.safeParse({
      rooms: { R01: { id: 'R01', name: 'x', exits: { north: { to: 'R02', type: 'door', category: 'diagonal' } } } },
    });
    expect(bad.success).toBe(false);
  });

  it('rejects an out-of-range skill rank', () => {
    const bad = DungeonSchema.safeParse({ player: { skills: { arcana: { rank: 9 } } } });
    expect(bad.success).toBe(false);
  });

  it('defaults the cartridge homes (player.spells, factions, room region) — old saves parse unchanged', () => {
    // A pre-cartridge save shape: none of the new fields present.
    const d = DungeonSchema.parse({
      player: { name: 'Vex', class: 'Mage' },
      rooms: { R01: { id: 'R01', name: 'Entry' } },
    });
    expect(d.player.spells).toEqual([]);
    expect(d.factions).toEqual({});
    expect(d.rooms.R01.region).toBe('');
    expect(emptyDungeon().factions).toEqual({});
  });

  it('parses spells with a defaulted circle and a room with a region stamp', () => {
    const d = DungeonSchema.parse({
      player: {
        spells: [
          { id: 'light', name: 'Light' },
          { id: 'ember', name: 'Ember', circle: 2 },
        ],
      },
      rooms: { R07: { id: 'R07', name: 'Gallery', region: 'dwarven_mines' } },
      factions: { deep_dwarves: 3 },
    });
    expect(d.player.spells[0].circle).toBe(1);
    expect(d.player.spells[1].circle).toBe(2);
    expect(d.rooms.R07.region).toBe('dwarven_mines');
    expect(d.factions.deep_dwarves).toBe(3);
  });

  // ---- occupants (persistent-agents layer) ----

  it('defaults rooms.*.occupants to [] — pre-occupants saves parse unchanged', () => {
    const d = DungeonSchema.parse({
      rooms: { R01: { id: 'R01', name: 'Entry' } },
    });
    expect(d.rooms.R01.occupants).toEqual([]);
  });

  it('fills OccupantSchema defaults from a minimal {id, name}', () => {
    const d = DungeonSchema.parse({
      rooms: { R02: { id: 'R02', name: 'Forge', occupants: [{ id: 'korag_smith', name: 'Korag' }] } },
    });
    expect(d.rooms.R02.occupants[0]).toEqual({
      id: 'korag_smith',
      name: 'Korag',
      role: 'npc',
      disposition: 'neutral',
      type: '',
      faction: '',
      hp_cur: null,
      hp_max: null,
      status: '',
      inventory: [],
      tags: [],
      sprite: null,
      notes: '',
    });
  });

  it('accepts a fully-specified occupant: merchant with tracked stock and nullable hp', () => {
    const parsed = DungeonSchema.safeParse({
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
              faction: 'deep_dwarves',
              inventory: [{ id: 'iron_lantern', name: 'Iron Lantern' }],
              tags: ['humanoid', 'dwarf'],
              notes: 'saw you rob the shrine',
            },
            {
              id: 'goblin_03',
              name: 'scarred goblin',
              role: 'monster',
              disposition: 'hostile',
              type: 'goblin',
              hp_cur: 3,
              hp_max: 10,
              status: 'wounded',
            },
          ],
        },
      },
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      const occ = parsed.data.rooms.R02.occupants;
      expect(occ[0].role).toBe('merchant');
      expect(occ[0].inventory[0].id).toBe('iron_lantern');
      expect(occ[0].hp_cur).toBeNull(); // never fought → unset
      expect(occ[1].type).toBe('goblin');
      expect(occ[1].hp_cur).toBe(3);
    }
  });

  it('rejects an unknown occupant role', () => {
    const bad = DungeonSchema.safeParse({
      rooms: { R02: { id: 'R02', name: 'x', occupants: [{ id: 'q', name: 'Q', role: 'questgiver' }] } },
    });
    expect(bad.success).toBe(false);
  });
});
