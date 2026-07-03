/**
 * fixture.ts — the shared mid-delve demo world for the Phase-A look mockup and the
 * Phase-B rehoming spike. Torch burning, a bloodied goblin faced, two explored floors
 * (so the map's depth selector has somewhere to look back to).
 */
import { DungeonSchema } from '../src/schema.js';

export function fixture() {
  return DungeonSchema.parse({
    meta: { turn: 23, depth: 1 },
    light: { source: 'Torch', ticks_remaining: 22 },
    player: {
      name: 'Bramble',
      class: 'Cleric',
      level: 3,
      hp: { cur: 17, max: 24 },
      defense: 14,
      stats: { str: 13, dex: 9, con: 14, int: 10, wis: 16, cha: 11 },
      skills: {
        Athletics: { rank: 2, marks: 1, marks_needed: 7 },
        Lore: { rank: 1, marks: 3, marks_needed: 5 },
        Stealth: { rank: 0, marks: 2, marks_needed: 3 },
      },
      conditions: [{ name: 'bleeding', ticks: 2 }],
      location: 'R04',
    },
    inventory: [
      { id: 'torch_1', name: 'Torch', lit: true, fuel: 22 },
      { id: 'torch_2', name: 'Torch', fuel: 40 },
      { id: 'mace', name: 'Iron Mace', equipped: true },
      { id: 'chain_shirt', name: 'Chain Shirt', worn: true },
      { id: 'rations', name: 'Rations', qty: 3 },
      { id: 'rusty_key', name: 'Rusty Key', notes: 'taken from the drowned porter' },
      { id: 'rope', name: 'Hempen Rope (50 ft)' },
    ],
    rooms: {
      R01: {
        id: 'R01',
        name: 'Entry Hall',
        depth: 1,
        ambient_light: 'grey daylight through the broken doors',
        exits: {
          north: { to: 'R02', type: 'archway' },
          east: { to: 'R03', type: 'door', state: 'open' },
        },
      },
      R02: {
        id: 'R02',
        name: 'Collapsed Gallery',
        depth: 1,
        exits: {
          south: { to: 'R01', type: 'archway' },
          north: { to: null, type: 'crawlspace' },
          east: { to: 'R04', type: 'door', state: 'broken' },
        },
      },
      R03: {
        id: 'R03',
        name: 'Flooded Cistern',
        depth: 1,
        contents: [{ id: 'cistern_wheel', name: 'Rusted Sluice Wheel', kind: 'feature' }],
        exits: {
          west: { to: 'R01', type: 'door', state: 'open' },
          north: { to: 'R04', type: 'archway' },
        },
      },
      R04: {
        id: 'R04',
        name: 'Reliquary of the Drowned Queen',
        depth: 1,
        contents: [
          { id: 'queen_altar', name: 'Barnacled Altar', kind: 'feature' },
          { id: 'goblin_2_corpse', name: 'Goblin corpse', kind: 'corpse' },
        ],
        exits: {
          south: { to: 'R03', type: 'archway' },
          west: { to: 'R02', type: 'door', state: 'broken' },
          east: { to: null, type: 'portcullis', state: 'locked', lock: 'key', lock_revealed: true },
          down: { to: 'R05', type: 'stairs_down', category: 'vertical' },
        },
      },
      R05: {
        id: 'R05',
        name: 'Stair Landing',
        depth: 2,
        exits: {
          up: { to: 'R04', type: 'stairs_up', category: 'vertical' },
          north: { to: 'R06', type: 'archway' },
        },
      },
      R06: {
        id: 'R06',
        name: 'Ossuary Gallery',
        depth: 2,
        contents: [{ id: 'bone_pile', name: 'Heaped Bones', kind: 'feature' }],
        exits: {
          south: { to: 'R05', type: 'archway' },
          east: { to: null, type: 'door', state: 'closed' },
        },
      },
    },
    bestiary: {
      goblin: {
        sprite_fragment: 'wiry green-skinned raider, cracked leather, jagged knife',
        hp_base: 8,
        defense: 12,
        tags: ['humanoid', 'small', 'fanged', 'clawed'],
      },
    },
    combat: {
      active: true,
      mobs: [{ id: 'goblin_1', type: 'goblin', name: 'Goblin Skirmisher', hp_cur: 5, hp_max: 8, status: 'bloodied' }],
    },
  });
}
