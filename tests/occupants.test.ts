import { describe, expect, it } from 'vitest';
import { DungeonSchema } from '../src/schema.js';
import { isEngaged, occupantById, presentOccupants, renderFigures, renderPresence } from '../src/occupants.js';

const world = () =>
  DungeonSchema.parse({
    player: { location: 'R02' },
    factions: { deep_dwarves: 2 },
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
            inventory: [
              { id: 'iron_lantern', name: 'iron lantern', qty: 1 },
              { id: 'gold', name: 'gold', qty: 40 },
            ],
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
    combat: { active: false, mobs: [] },
  });

describe('occupants — lookup helpers', () => {
  it('occupantById finds an occupant by room + id', () => {
    expect(occupantById(world(), 'R02', 'korag_smith')?.name).toBe('Korag');
    expect(occupantById(world(), 'R02', 'nobody')).toBeUndefined();
  });

  it('isEngaged is derived from combat.mobs membership', () => {
    const d = world();
    expect(isEngaged(d, 'goblin_03')).toBe(false);
    d.combat.mobs.push({ id: 'goblin_03', type: 'goblin', name: 'scarred goblin', hp_cur: 3, hp_max: 10 } as any);
    expect(isEngaged(d, 'goblin_03')).toBe(true);
  });

  it('presentOccupants excludes engaged occupants', () => {
    const d = world();
    expect(presentOccupants(d, 'R02').map(o => o.id)).toEqual(['korag_smith', 'goblin_03']);
    d.combat.mobs.push({ id: 'goblin_03', type: 'goblin', name: 'scarred goblin', hp_cur: 3, hp_max: 10 } as any);
    expect(presentOccupants(d, 'R02').map(o => o.id)).toEqual(['korag_smith']);
  });
});

describe('occupants — renderPresence (model-facing)', () => {
  it('renders ids-first with role, disposition, faction standing, stock, and wounds', () => {
    const line = renderPresence(world());
    expect(line).toContain('Present: ');
    expect(line).toContain('korag_smith "Korag" (merchant, friendly; deep_dwarves +2 (tolerated))');
    expect(line).toContain('[stock: iron lantern, gold x40]');
    expect(line).toContain('goblin_03 "scarred goblin" (monster, hostile, wounded 3/10)');
  });

  it('omits engaged occupants (they render under Combat:)', () => {
    const d = world();
    d.combat.mobs.push({ id: 'goblin_03', type: 'goblin', name: 'scarred goblin', hp_cur: 3, hp_max: 10 } as any);
    const line = renderPresence(d);
    expect(line).toContain('korag_smith');
    expect(line).not.toContain('goblin_03');
  });

  it('returns "" when no non-engaged occupants are present', () => {
    const d = DungeonSchema.parse({ player: { location: 'R02' }, rooms: { R02: { id: 'R02', name: 'Forge' } } });
    expect(renderPresence(d)).toBe('');
  });

  it('shows no faction clause when the occupant is unaffiliated', () => {
    const d = DungeonSchema.parse({
      player: { location: 'R02' },
      rooms: { R02: { id: 'R02', name: 'x', occupants: [{ id: 'hermit', name: 'Hermit', role: 'npc' }] } },
    });
    expect(renderPresence(d)).toBe('Present: hermit "Hermit" (npc, neutral)');
  });
});

describe('occupants — renderFigures (player-facing footer)', () => {
  it('renders names with the one actionable flag, non-engaged only', () => {
    expect(renderFigures(world())).toBe('Figures: Korag (trades), scarred goblin (hostile)');
  });

  it('drops an engaged figure and returns "" when the room empties', () => {
    const d = world();
    d.combat.mobs.push({ id: 'goblin_03', type: 'goblin', name: 'scarred goblin', hp_cur: 3, hp_max: 10 } as any);
    expect(renderFigures(d)).toBe('Figures: Korag (trades)');
    const empty = DungeonSchema.parse({ player: { location: 'R02' }, rooms: { R02: { id: 'R02', name: 'x' } } });
    expect(renderFigures(empty)).toBe('');
  });

  it('a neutral non-merchant NPC shows a bare name (no flag)', () => {
    const d = DungeonSchema.parse({
      player: { location: 'R02' },
      rooms: { R02: { id: 'R02', name: 'x', occupants: [{ id: 'hermit', name: 'Hermit', role: 'npc' }] } },
    });
    expect(renderFigures(d)).toBe('Figures: Hermit');
  });
});
