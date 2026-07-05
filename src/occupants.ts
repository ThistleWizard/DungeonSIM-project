/**
 * occupants.ts — PURE presence helpers for the persistent-agents layer (occupants spec §9).
 *
 * The applier owns the occupant ↔ combat-mob ↔ corpse LIFECYCLE (applier.ts); this module owns
 * only the READ side: who is here, are they engaged, and the two presence strings —
 *   - `renderPresence` → the model-facing `Present:` line folded into `[CURRENT STATE]` (inject.ts).
 *     NOT darkness-gated: the model adjudicates the lurker it knows about.
 *   - `renderFigures`  → the player-facing `Figures:` footer line (footer.ts). The CALLER lit-gates
 *     it exactly like room contents — darkness conceals figures the same as items.
 * Engagement is DERIVED (an occupant is engaged iff its id is in `combat.mobs`); every presence
 * line filters engaged occupants out, since they render under `Combat:` — so no id appears twice.
 * Mirrors cartridges.ts/sprites.ts: pure, no ST dependency, defensive against a raw/partial tree.
 */
import { standingLabel } from './cartridges.js';
import type { Dungeon, Occupant } from './schema.js';

/** The occupant record for `id` in a given room, or undefined. */
export function occupantById(d: Dungeon, roomId: string, id: string): Occupant | undefined {
  const arr = d.rooms?.[roomId]?.occupants;
  return Array.isArray(arr) ? arr.find(o => o && o.id === id) : undefined;
}

/** Is this occupant currently engaged? Derived: its id is present in `combat.mobs`. */
export function isEngaged(d: Dungeon, id: string): boolean {
  const mobs = d.combat?.mobs;
  return Array.isArray(mobs) && mobs.some(m => m && m.id === id);
}

/** The NON-ENGAGED occupants of a room (engaged ones render under Combat:, never twice). */
export function presentOccupants(d: Dungeon, roomId: string): Occupant[] {
  const arr = d.rooms?.[roomId]?.occupants;
  if (!Array.isArray(arr)) return [];
  return arr.filter(o => o && !isEngaged(d, o.id));
}

const signed = (n: number): string => (n > 0 ? `+${n}` : `${n}`);

/** `name` or `name x3` — the shared inventory/contents grammar (inject.ts `Here:`/`Carrying:`). */
const qtyLabel = (name: string, qty: number): string => (qty > 1 ? `${name} x${qty}` : name);

/**
 * Model-facing `Present:` line for the player's current room — terse, ids FIRST (the model must
 * address them), the merchant's stock inline (it IS the shop's working memory), and the live
 * faction standing beside the personal stance. Not lit-gated. '' when nothing non-engaged is here.
 *
 *   Present: korag_smith "Korag" (merchant, friendly; deep_dwarves +2 tolerated) [stock: gold x40],
 *            goblin_03 "scarred goblin" (monster, hostile, wounded 3/10)
 */
export function renderPresence(d: Dungeon): string {
  const loc = d.player?.location;
  if (!loc) return '';
  const here = presentOccupants(d, loc);
  if (here.length === 0) return '';

  const parts = here.map(o => {
    const attrs: string[] = [o.role, o.disposition];
    if (o.faction) {
      const n = d.factions?.[o.faction] ?? 0;
      attrs.push(`${o.faction} ${signed(n)} (${standingLabel(n)})`);
    }
    // Personal stance and any tribal standing are separated by ';'; wound/status folds in after.
    let inner = o.faction ? `${o.role}, ${o.disposition}; ${attrs[2]}` : `${o.role}, ${o.disposition}`;
    const hp = o.hp_cur != null && o.hp_max != null ? `${o.hp_cur}/${o.hp_max}` : '';
    const woundBits = [o.status, hp].filter(Boolean).join(' ');
    if (woundBits) inner += `, ${woundBits}`;

    let s = `${o.id} "${o.name}" (${inner})`;
    if (o.role === 'merchant' && Array.isArray(o.inventory) && o.inventory.length) {
      s += ` [stock: ${o.inventory.map(it => qtyLabel(it.name, it.qty)).join(', ')}]`;
    }
    return s;
  });
  return `Present: ${parts.join(', ')}`;
}

/**
 * Player-facing `Figures:` footer line — names + the one flag a player acts on (a merchant
 * TRADES, a hostile is HOSTILE). Non-engaged only. '' when nothing non-engaged is here, so the
 * footer stays its common three lines. The CALLER (footer.ts) lit-gates this like room contents.
 *
 *   Figures: Korag (trades), scarred goblin (hostile)
 */
export function renderFigures(d: Dungeon): string {
  const loc = d.player?.location;
  if (!loc) return '';
  const here = presentOccupants(d, loc);
  if (here.length === 0) return '';

  const parts = here.map(o => {
    const flag = o.role === 'merchant' ? 'trades' : o.disposition === 'hostile' ? 'hostile' : '';
    return flag ? `${o.name} (${flag})` : o.name;
  });
  return `Figures: ${parts.join(', ')}`;
}
