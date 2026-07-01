import { describe, expect, it } from 'vitest';
import { DungeonSchema, emptyDungeon, type Dungeon } from '../src/schema.js';
import {
  renderActiveCartridges,
  renderCartridges,
  selectCartridges,
  standingLabel,
} from '../src/cartridges.js';
import { DEFAULT_LIBRARY, type Cartridge, type CartridgeLibrary } from '../src/library.js';

// ---------- a synthetic test library (content-independent logic tests) ----------

const classCart: Cartridge = {
  id: 'class.mage',
  title: 'The Arcane Arts',
  trigger: { kind: 'class', match: 'Mage' },
  rules: 'CASTING: adjudicate arcane magic.',
  showSpells: true,
};
const regionCart: Cartridge = {
  id: 'region.test_mines',
  title: 'The Test Mines',
  trigger: { kind: 'region', match: 'test_mines' },
  rules: 'REGION RULES TEXT.',
  factions: ['dwarves', 'goblins'],
};
const condCart: Cartridge = {
  id: 'condition.cursed',
  title: 'The Weight of a Curse',
  trigger: { kind: 'condition', match: 'Cursed' },
  rules: 'CURSE RULES TEXT.',
};
const LIB: CartridgeLibrary = {
  id: 'test-lib',
  name: 'Test Library',
  cartridges: [classCart, regionCart, condCart],
};

const inMines = (extra: Record<string, unknown> = {}): Dungeon =>
  DungeonSchema.parse({
    player: { location: 'R05', ...extra },
    rooms: { R05: { id: 'R05', name: 'Gallery', region: 'test_mines' } },
  });

// ---------- selection ----------

describe('selectCartridges — derived-only selection', () => {
  it('selects a class cartridge on player.class, case-insensitively', () => {
    const d = DungeonSchema.parse({ player: { class: 'mage' } });
    expect(selectCartridges(d, LIB).map(c => c.id)).toEqual(['class.mage']);
  });

  it('does not select for the default class or a freeform class (exact match, not substring)', () => {
    expect(selectCartridges(emptyDungeon(), LIB)).toEqual([]); // class 'Wanderer'
    const freeform = DungeonSchema.parse({ player: { class: 'Battle Mage' } });
    expect(selectCartridges(freeform, LIB)).toEqual([]);
  });

  it('selects a region cartridge only while the player stands in a stamped room', () => {
    expect(selectCartridges(inMines(), LIB).map(c => c.id)).toEqual(['region.test_mines']);
    // Same dungeon, player steps into an unstamped room: the cartridge retires.
    const d = inMines();
    d.rooms.R06 = DungeonSchema.parse({ rooms: { R06: { id: 'R06', name: 'Cave' } } }).rooms.R06;
    d.player.location = 'R06';
    expect(selectCartridges(d, LIB)).toEqual([]);
  });

  it('does not select a region cartridge when the current room is unknown', () => {
    const d = DungeonSchema.parse({ player: { location: 'R99' } });
    expect(selectCartridges(d, LIB)).toEqual([]);
  });

  it('an empty-string region stamp never matches, even an empty-string trigger', () => {
    const weird: CartridgeLibrary = {
      id: 'w',
      name: 'w',
      cartridges: [{ id: 'region.blank', title: 'B', trigger: { kind: 'region', match: '' }, rules: 'X' }],
    };
    const d = DungeonSchema.parse({
      player: { location: 'R01' },
      rooms: { R01: { id: 'R01', name: 'Entry' } }, // region defaults to ''
    });
    expect(selectCartridges(d, weird)).toEqual([]);
  });

  it('selects a condition cartridge while the condition is active, case-insensitively', () => {
    const d = DungeonSchema.parse({ player: { conditions: [{ name: 'cursed', ticks: null }] } });
    expect(selectCartridges(d, LIB).map(c => c.id)).toEqual(['condition.cursed']);
    d.player.conditions = [];
    expect(selectCartridges(d, LIB)).toEqual([]);
  });

  it('multiple cartridges live at once, in library order', () => {
    const d = inMines({ class: 'Mage', conditions: [{ name: 'Cursed', ticks: 3 }] });
    expect(selectCartridges(d, LIB).map(c => c.id)).toEqual([
      'class.mage',
      'region.test_mines',
      'condition.cursed',
    ]);
  });

  it('never throws on a malformed (unvalidated) tree — selects nothing', () => {
    const junk = { player: { conditions: 'not-an-array' }, rooms: null } as unknown as Dungeon;
    expect(selectCartridges(junk, LIB)).toEqual([]);
    expect(selectCartridges({} as Dungeon, LIB)).toEqual([]);
  });
});

// ---------- rendering ----------

describe('renderCartridges — the injected sections', () => {
  it('renders the trigger kind + title as the header and the rules verbatim', () => {
    const out = renderCartridges([regionCart], inMines());
    expect(out).toContain('[REGION RULES — The Test Mines]');
    expect(out).toContain('REGION RULES TEXT.');
  });

  it('renders spells known for a showSpells cartridge (and "none" when empty)', () => {
    const bare = DungeonSchema.parse({ player: { class: 'Mage' } });
    expect(renderCartridges([classCart], bare)).toContain('Spells known: none');
    const learned = DungeonSchema.parse({
      player: {
        class: 'Mage',
        spells: [
          { id: 'light', name: 'Light' },
          { id: 'ember', name: 'Ember', circle: 2 },
        ],
      },
    });
    expect(renderCartridges([classCart], learned)).toContain('Spells known: Light (circle 1), Ember (circle 2)');
  });

  it('renders live faction standings with threshold labels; a missing key reads 0 (neutral)', () => {
    const d = inMines();
    d.factions = { dwarves: 2, goblins: -3 };
    const out = renderCartridges([regionCart], d);
    expect(out).toContain('Standing: dwarves +2 (tolerated), goblins -3 (hostile)');
    d.factions = {};
    expect(renderCartridges([regionCart], d)).toContain('Standing: dwarves 0 (neutral), goblins 0 (neutral)');
  });

  it('renders nothing for an empty selection', () => {
    expect(renderCartridges([], emptyDungeon())).toBe('');
  });

  it('renderActiveCartridges composes select + render', () => {
    const d = inMines();
    d.factions = { dwarves: 5 };
    const out = renderActiveCartridges(d, LIB);
    expect(out).toContain('[REGION RULES — The Test Mines]');
    expect(out).toContain('dwarves +5 (trusted)');
    expect(renderActiveCartridges(emptyDungeon(), LIB)).toBe('');
  });
});

describe('standingLabel — the threshold words', () => {
  it('maps the five bands', () => {
    expect(standingLabel(-5)).toBe('hostile');
    expect(standingLabel(-3)).toBe('hostile');
    expect(standingLabel(-2)).toBe('wary');
    expect(standingLabel(-1)).toBe('wary');
    expect(standingLabel(0)).toBe('neutral');
    expect(standingLabel(1)).toBe('tolerated');
    expect(standingLabel(2)).toBe('tolerated');
    expect(standingLabel(3)).toBe('trusted');
    expect(standingLabel(5)).toBe('trusted');
  });
});

// ---------- the shipped library (content anchors, so an edit can't silently drop the engine tie-ins) ----------

describe('DEFAULT_LIBRARY — shipped content', () => {
  it('ships exactly the v1 scope: class.mage + region.dwarven_mines', () => {
    expect(DEFAULT_LIBRARY.cartridges.map(c => c.id).sort()).toEqual(['class.mage', 'region.dwarven_mines']);
  });

  it('class.mage triggers on the chargen class string and teaches the light-economy tie-in', () => {
    const mage = DungeonSchema.parse({ player: { class: 'Mage' } });
    const picked = selectCartridges(mage, DEFAULT_LIBRARY);
    expect(picked.map(c => c.id)).toEqual(['class.mage']);
    const cart = picked[0];
    expect(cart.showSpells).toBe(true);
    // Mechanical anchors: the conjured-light item rides the script-owned light economy,
    // and learning a spell writes the tracked player.spells home.
    expect(cart.rules).toContain('lit:true');
    expect(cart.rules).toContain("_.insert('player.spells'");
  });

  it('region.dwarven_mines triggers on the region stamp and teaches standing mutations', () => {
    const d = DungeonSchema.parse({
      player: { location: 'R07' },
      rooms: { R07: { id: 'R07', name: 'Ore Gallery', region: 'dwarven_mines', depth: 3 } },
    });
    const picked = selectCartridges(d, DEFAULT_LIBRARY);
    expect(picked.map(c => c.id)).toEqual(['region.dwarven_mines']);
    const cart = picked[0];
    // Its factions render as live standings, and its rules teach the _.add mutation + stamping.
    expect(cart.factions).toEqual(['deep_dwarves', 'gravemaw_goblins']);
    expect(cart.rules).toContain("_.add('factions.");
    expect(cart.rules).toContain("region:'dwarven_mines'");
    const out = renderCartridges(picked, d);
    expect(out).toContain('[REGION RULES —');
    expect(out).toContain('deep_dwarves 0 (neutral)');
  });

  it('§16 anti-railroading framing is present in both cartridges (affordance, permission to stay silent)', () => {
    const mage = DEFAULT_LIBRARY.cartridges.find(c => c.id === 'class.mage')!;
    const mines = DEFAULT_LIBRARY.cartridges.find(c => c.id === 'region.dwarven_mines')!;
    expect(mage.rules.toLowerCase()).toContain('never steer');
    expect(mines.rules.toLowerCase()).toContain('not a quest');
    expect(mines.rules.toLowerCase()).toContain('never nudge');
  });
});
