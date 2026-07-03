/**
 * library.ts — the cartridge LIBRARY: format + the bundled default content (§13).
 *
 * A cartridge is authored CONTENT, not engine (the pack.ts precedent): rules-text —
 * the fiction plus how to adjudicate it — dormant until a trigger in validated state
 * activates it. The trigger is DATA; the payload is RULES. Cartridges are pure data
 * (no functions), so a future library can be a JSON manifest the way the DawnLike
 * sprite pack is. The pure selector/renderer lives in cartridges.ts; the library
 * flows into the runtime as a dependency (`deps.library`, defaulting to
 * `DEFAULT_LIBRARY`) exactly like `deps.pack`.
 *
 * AUTHORING DISCIPLINE (§13 caveat 2, and the brief's failure mode): the SYSTEM holds
 * a full library at zero per-turn cost; the shipped CONTENT is deliberately tiny —
 * one class, one region, both chosen because they drive real engine mechanics through
 * existing verbs. Growth is v1.1 library work, not engine work.
 *
 * TONE RAIL (§16, non-negotiable): every cartridge's rules-text frames its content as
 * AFFORDANCES the player may pull on or ignore — never as pending objectives. The
 * dungeon is an indifferent WORLD, not a STORYTELLER. Keep that register when
 * authoring new cartridges.
 */

/** How a cartridge is switched on, from validated state. All matches case-insensitive. */
export type CartridgeTrigger =
  | { kind: 'class'; match: string } // player.class equals match (exact; freeform classes get none)
  | { kind: 'region'; match: string } // rooms[player.location].region equals match ('' never matches)
  | { kind: 'condition'; match: string }; // any player.conditions[].name equals match

export interface Cartridge {
  /** Stable id, `<kind>.<name>`, e.g. 'class.mage', 'region.dwarven_mines'. */
  id: string;
  /** Header line of the injected section: [REGION RULES — <title>]. */
  title: string;
  trigger: CartridgeTrigger;
  /** The payload: rules-text injected verbatim under the header while live. */
  rules: string;
  /** Faction ids whose LIVE standing (with threshold label) renders under the rules. */
  factions?: string[];
  /** Render the player's known spells under the rules (caster classes). */
  showSpells?: boolean;
}

export interface CartridgeLibrary {
  id: string;
  name: string;
  cartridges: Cartridge[];
}

// ---------------------------------------------------------------------------
// The shipped v1 content: one class, one region. Author narrowly; the system is broad.
// ---------------------------------------------------------------------------

/**
 * class.mage — chosen because §13's own example is the sharpest proof: a cantrip that
 * touches the script-owned light economy. Casting rides the EXISTING action-resolution
 * engine; the Light spell is a fuel-bearing lit item, so duration IS the fuel mechanic.
 */
const CLASS_MAGE: Cartridge = {
  id: 'class.mage',
  title: 'The Arcane Arts',
  trigger: { kind: 'class', match: 'Mage' },
  showSpells: true,
  rules: `\
The player character is a MAGE. Adjudicate arcane magic with these rules while that is true.
CASTING A KNOWN SPELL (the tracked list below is authoritative - not your memory):
- Routine, minor use of a known spell under calm conditions simply works: no roll, narrate it.
- Risky, contested, hurried, or pushed-beyond-scope casting resolves through the standard action resolution as an Arcana check; scale the DC with the spell's circle and the ambition of the effect.
- A failed cast fizzles (the moment is spent). A severe failure (natural 1, or missed by 5+) MISCASTS: adjudicate a real cost - HP via _.add('player.hp.cur', -n), a condition via _.insert('player.conditions', {name:'...', ticks:n}), or an unwanted side effect in the fiction.
LIGHT (when known) has a tracked mechanic. On a successful cast, emit:
  _.insert('inventory', {id:'conjured_light_1', name:'conjured light', fuel:20, lit:true, notes:'spell glow - fades when spent'});//cast Light
The script burns it down and drives the Light line automatically - NEVER track its duration yourself. It cannot be refuelled; when it gutters out, casting again conjures a new one (bump the id: conjured_light_2, ...). Dismissing it early is _.remove('inventory', '<its id>').
LEARNING: new spells come only from the world - a scroll studied, a tome deciphered, a teacher. When one is truly learned, record it: _.insert('player.spells', {id:'<snake_id>', name:'<Name>', circle:<1-3>});//learned from ... Higher circles cast at higher DCs with uglier miscasts.
RITUAL / FREEFORM MAGIC: improvised workings beyond the known list are possible but slow, costly, and resolved as risky actions. The known list is what is RELIABLE, not the boundary of the possible.
TONE: magic is a tool the dungeon is indifferent to. Never steer the player toward or away from casting; spells are affordances the player may use, ignore, or misuse - like any other tool they carry.`,
};

/**
 * region.dwarven_mines — §13's named candidate: factions + within-cartridge branching,
 * carried entirely by the tracked `factions` standing home. The rules-text teaches its
 * own mutations and the room-stamping discipline that keeps itself loaded.
 */
const REGION_DWARVEN_MINES: Cartridge = {
  id: 'region.dwarven_mines',
  title: 'The Ironvein Delvings',
  trigger: { kind: 'region', match: 'dwarven_mines' },
  factions: ['deep_dwarves', 'gravemaw_goblins'],
  rules: `\
The player stands in the IRONVEIN DELVINGS: worked-out dwarven mine-galleries beneath the natural caves. Square-cut passages, ore-cart rails, flooded sumps, silent machinery, forge-warmth in the deep seams (use ambient_light for lava-glow or a still-burning forge where apt).
STAMPING: every room you author inside the delvings carries region:'dwarven_mines' in its room-add. Rooms beyond the workings (raw caves, other architecture) go unstamped; these rules retire when the player leaves the stamped rooms and return when they re-enter.
WHO HOLDS THE DEEP - two powers, each pursuing its own ends whether or not the player ever engages:
- deep_dwarves: a remnant clan-hold dug in around their last hot forge. Disciplined, suspicious, honourable in trade. They hold, repair, reclaim.
- gravemaw_goblins: a warren swollen into the abandoned galleries. Numerous, hungry, cunning rather than brave. They raid, strip, expand.
Their war advances offstage with or without the player: patrols, fresh barricades, galleries already stripped, a skirmish overheard through a wall. Show it moving on its own.
STANDING (tracked - current values below): each faction's regard for the player is an integer, script-clamped to -5..+5. Change it ONLY for a meaningful act that faction witnesses or plausibly discovers - aid given, trade honoured, a patrol slaughtered, a betrayal revealed - one point per act: _.add('factions.deep_dwarves', 1);//reason (or -1; goblin id: gravemaw_goblins). Never drift it turn-by-turn; most turns change nothing.
READ STANDING AS: -5..-3 hostile (attacked or driven off on sight) | -2..-1 wary (watched, blocked, overcharged) | 0 neutral (strangers) | +1..+2 tolerated (safe passage, trade possible) | +3..+5 trusted (the hold opens: shelter, aid, fair prices, work worth doing). Each faction is independent; helping one costs the other only when word could plausibly reach it.
MOBS here draw from the existing bestiary vocabulary (goblin/hobgoblin humanoids, vermin like rat and bat, the odd construct left running). Dwarves are NPCs before they are enemies.
TONE: the delvings are a SITUATION, not a quest. Siding with either power, playing both, robbing both, or walking through untouched are all legitimate playthroughs. Never nudge the player toward involvement, never frame the conflict as their responsibility, and let silence about it stand.`,
};

/** The bundled default library. Swap the module (or pass deps.library) to ship different content. */
export const DEFAULT_LIBRARY: CartridgeLibrary = {
  id: 'builtin-v1',
  name: 'DungeonState v1 Cartridges',
  cartridges: [CLASS_MAGE, REGION_DWARVEN_MINES],
};
