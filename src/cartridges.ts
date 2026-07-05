/**
 * cartridges.ts — the PURE cartridge selector + renderer (§13 conditional injection).
 * No SillyTavern, no DOM → fully unit-testable. Same content-vs-logic split as
 * pack.ts/sprites.ts: the LIBRARY (library.ts) is swappable authored content; this
 * module is the deterministic switch that reads validated state and decides which
 * cartridges are live and how their sections render into the injected block.
 *
 * The same move the whole project makes, a third time: inject the CURRENT
 * character's/region's RULES, not all rules — context cost scales with where you
 * ARE, not with how much game EXISTS.
 *
 * Selection is DERIVED-ONLY: a pure function of the dungeon tree, no activation
 * state stored anywhere. That is what makes cartridge injection rewind-correct for
 * free (the injected string is re-rendered from the tree on every turn AND every
 * rewind path). Class cannot flicker (set once at chargen); conditions vanish on
 * cure, which is correct; a region unloads when the player leaves its stamped
 * rooms — that unload IS the token win, not a defect. Latching is a documented
 * later question for genuinely transition-triggered content.
 */
import type { Dungeon } from './schema.js';
import type { Cartridge, CartridgeLibrary, CartridgeTrigger } from './library.js';

/**
 * Standing → threshold word, the vocabulary cartridge rules-text speaks in (so rules
 * reference stable words, not raw numbers). Bounds ride the applier's [-5, +5] clamp.
 */
export function standingLabel(n: number): string {
  if (n <= -3) return 'hostile';
  if (n < 0) return 'wary';
  if (n === 0) return 'neutral';
  if (n <= 2) return 'tolerated';
  return 'trusted';
}

/**
 * Does one trigger match the current tree? Defensive against unvalidated state
 * (loadDungeon keeps a raw tree when validation fails) — never throws, just misses.
 */
export function matchesTrigger(d: Dungeon, t: CartridgeTrigger): boolean {
  // `match` may carry aliases (e.g. ['Thief','Rogue'] across a chargen rename) — any one hits.
  const wants = (Array.isArray(t.match) ? t.match : [t.match]).map(m => m.toLowerCase());
  switch (t.kind) {
    case 'class': {
      // Exact (case-insensitive) match: the chargen classes are canonical strings; a
      // freeform class gets no cartridge (it was adjudicated its own kit at chargen).
      const c = d?.player?.class;
      return typeof c === 'string' && wants.includes(c.toLowerCase());
    }
    case 'region': {
      // Live exactly while the player stands in a stamped room. '' (unstamped) never
      // matches, so an empty-match trigger cannot latch onto ordinary rooms.
      const loc = d?.player?.location;
      const region = loc && d?.rooms ? d.rooms[loc]?.region : undefined;
      return typeof region === 'string' && region !== '' && wants.includes(region.toLowerCase());
    }
    case 'condition': {
      const conds = d?.player?.conditions;
      return (
        Array.isArray(conds) &&
        conds.some(c => typeof (c as { name?: unknown })?.name === 'string' && wants.includes(c.name.toLowerCase()))
      );
    }
    default:
      return false;
  }
}

/** Select the live cartridges — a pure filter, deterministic in library order. */
export function selectCartridges(d: Dungeon, library: CartridgeLibrary): Cartridge[] {
  const carts = library?.cartridges;
  if (!Array.isArray(carts)) return [];
  return carts.filter(c => c?.trigger && matchesTrigger(d, c.trigger));
}

const signed = (n: number): string => (n > 0 ? `+${n}` : `${n}`);

/**
 * Render selected cartridges as bracketed sections in the state block's visual grammar.
 * The trigger kind is in the header so the model knows WHY the rules are live
 * ([CLASS RULES — …] / [REGION RULES — …] / [CONDITION RULES — …]). Declarative
 * dynamic sections (spells known, faction standings) are filled from the tree here —
 * cartridges stay pure data.
 */
export function renderCartridges(selected: Cartridge[], d: Dungeon): string {
  const blocks: string[] = [];
  for (const c of selected) {
    const lines: string[] = [`[${c.trigger.kind.toUpperCase()} RULES — ${c.title}]`, c.rules.trim()];
    if (c.showSpells) {
      const spells = Array.isArray(d?.player?.spells) ? d.player.spells : [];
      lines.push(
        `Spells known: ${spells.length ? spells.map(s => `${s.name} (circle ${s.circle ?? 1})`).join(', ') : 'none'}`,
      );
    }
    if (c.showPrecepts) {
      const precepts = Array.isArray(d?.player?.precepts) ? d.player.precepts : [];
      lines.push(`Precepts: ${precepts.length ? precepts.join(' | ') : 'none recorded'}`);
    }
    if (c.factions?.length) {
      const standings = d?.factions && typeof d.factions === 'object' ? d.factions : {};
      lines.push(
        `Standing: ${c.factions
          .map(id => {
            const n = typeof standings[id] === 'number' ? standings[id] : 0;
            return `${id} ${signed(n)} (${standingLabel(n)})`;
          })
          .join(', ')}`,
      );
    }
    blocks.push(lines.join('\n'));
  }
  return blocks.join('\n\n');
}

/** Select + render in one step — what the injection layer calls. '' when nothing is live. */
export function renderActiveCartridges(d: Dungeon, library: CartridgeLibrary): string {
  return renderCartridges(selectCartridges(d, library), d);
}
