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
 * a full library at zero per-turn cost; the shipped CONTENT stays lean — the four
 * chargen classes and one region, each chosen because it drives real engine mechanics
 * through existing verbs. Growth is library work, not engine work.
 *
 * TONE RAIL (§16, non-negotiable): every cartridge's rules-text frames its content as
 * AFFORDANCES the player may pull on or ignore — never as pending objectives. The
 * dungeon is an indifferent WORLD, not a STORYTELLER. Keep that register when
 * authoring new cartridges.
 */

/**
 * How a cartridge is switched on, from validated state. All matches case-insensitive.
 * `match` may be a list of ALIASES (any one matches) — e.g. ['Thief','Rogue'] so a save
 * from before a chargen rename still activates its class cartridge.
 */
export type CartridgeTrigger =
  | { kind: 'class'; match: string | string[] } // player.class equals match (exact; freeform classes get none)
  | { kind: 'region'; match: string | string[] } // rooms[player.location].region equals match ('' never matches)
  | { kind: 'condition'; match: string | string[] }; // any player.conditions[].name equals match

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
  /** Render the player's tracked precepts under the rules (faith-bound classes). */
  showPrecepts?: boolean;
}

export interface CartridgeLibrary {
  id: string;
  name: string;
  cartridges: Cartridge[];
}

// ---------------------------------------------------------------------------
// The shipped content: the four chargen classes + one region. Author narrowly; the system is broad.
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
- ATTACK SPELLS in combat are as routine a weapon as a sword - resolve one exactly like a weapon attack through the combat engine: Check_Total = roll_d20 + INT modifier + Arcana rank (in place of the weapon skill), vs the target's Defense; damage from the success-degree bands, treating the spell's circle as its weapon class (circle 1 = Light, circle 2 = Medium, circle 3 = Heavy). A miss is a fizzle; a natural 1 or a miss by 5+ MISCASTS as above. No spell auto-hits: do not hedge, improvise a different subsystem, or make the caster justify the spell working.
LIGHT (when known) has a tracked mechanic. On a successful cast, emit:
  _.insert('inventory', {id:'conjured_light_1', name:'conjured light', fuel:20, lit:true, notes:'spell glow - fades when spent'});//cast Light
The script burns it down and drives the Light line automatically - NEVER track its duration yourself. It cannot be refuelled; when it gutters out, casting again conjures a new one (bump the id: conjured_light_2, ...). Dismissing it early is _.remove('inventory', '<its id>').
LEARNING: new spells come only from the world - a scroll studied, a tome deciphered, a teacher. When one is truly learned, record it: _.insert('player.spells', {id:'<snake_id>', name:'<Name>', circle:<1-3>});//learned from ... Higher circles cast at higher DCs with uglier miscasts.
RITUAL / FREEFORM MAGIC: improvised workings beyond the known list are possible but slow, costly, and resolved as risky actions. The known list is what is RELIABLE, not the boundary of the possible.
TONE: magic is a tool the dungeon is indifferent to. Never steer the player toward or away from casting; spells are affordances the player may use, ignore, or misuse - like any other tool they carry.`,
};

/**
 * class.fighter — martial identity through existing verbs only: maneuvers ride the
 * action-resolution engine, stances and the Second Wind spent-marker are plain
 * conditions (ticks:null + explicit remove — conditions do not auto-expire yet), the
 * self-heal is one _.add. Availability is always readable from [CURRENT STATE].
 */
const CLASS_FIGHTER: Cartridge = {
  id: 'class.fighter',
  title: "The Soldier's Trade",
  trigger: { kind: 'class', match: 'Fighter' },
  rules: `\
The player character is a FIGHTER. Adjudicate martial prowess with these rules while that is true.
MANEUVERS: shove, disarm, drive back, trip, protect another - resolve through the standard action resolution (Melee, or Athletics for raw force) against a DC set by the target's size and footing. On success the effect is REAL: narrate it and track what is trackable (a disarmed blade becomes a floor item via _.insert('rooms.<id>.contents', {...}); a shoved mob's position lives in the fiction). A fighter attempting these is competent, not reckless - grade DCs accordingly.
STANCES (one at a time, or none) - a deliberate act, tracked as a condition:
  _.insert('player.conditions', {name:'stance: guarded', ticks:null});//taking a defensive footing
  guarded - defense-minded: enemies strike at -2; the fighter's own attacks at -2.
  aggressive - all-out: the fighter attacks at +2 and deals +2 damage; enemies strike at +2.
  braced - set against force: shoves, charges, and knockdowns against the fighter resolve at +4 DC; holding a line or a doorway is what this is for.
Switching or dropping a stance is _.remove('player.conditions', 'stance: <old>') (plus the new insert). Stances persist until changed - NEVER tick them down. Outside combat a stance is mostly posture; apply it only where it plausibly matters.
SECOND WIND (once per rest): between blows the fighter digs deep - recover 4 + CON modifier + level HP (minimum 1; no roll): _.add('player.hp.cur', <n>);//second wind - and mark it spent in the same turn: _.insert('player.conditions', {name:'winded', ticks:null});//second wind used. While 'winded' is among the conditions Second Wind is NOT available; a real rest (the extended-action protocol, not a pause for breath) clears it: _.remove('player.conditions', 'winded');//rested.
ARMS LORE: the fighter reads weapons, armor, and fortifications at a glance - a blade's quality, an armor's weak point, whether a door can be forced - and fights competently with improvised weapons. This is knowledge, not a bonus; let it shape what you narrate and which checks are even needed.
TONE: martial skill is a tool the dungeon is indifferent to. Never steer the player toward or away from violence; stances and maneuvers are affordances the player may use, ignore, or misuse - like any other tool they carry.`,
};

/**
 * class.thief — three subsystems, all landing in tracked state: stealth is a condition,
 * sneak attack consumes it, and a SPOTTED trap is authored into room contents as a
 * kind:'trap' item (the schema home already exists) so trap-play sticks instead of
 * living in prose. Aliased to 'Rogue' for saves predating the chargen rename.
 */
const CLASS_THIEF: Cartridge = {
  id: 'class.thief',
  title: 'The Quiet Trade',
  trigger: { kind: 'class', match: ['Thief', 'Rogue'] },
  rules: `\
The player character is a THIEF. Adjudicate stealth and skulduggery with these rules while that is true.
STEALTH is tracked, not remembered. Slipping into hiding is a Stealth check against a DC from cover, noise, and light; on success emit:
  _.insert('player.conditions', {name:'hidden', ticks:null});//slipped into shadow
While 'hidden' is among the conditions, unaware creatures act like it - they patrol on, face the wrong way, can be bypassed or ambushed. Hiding BREAKS - _.remove('player.conditions', 'hidden') - the moment the thief attacks, makes real noise, or is caught by light or a searcher's success. LIGHT MATTERS: a carried lit source (check the Light line) makes hiding from sighted creatures near-impossible - grade the DC brutally or refuse the attempt; darkness is the trade's natural home, and the thief is as blind in it as anyone.
SNEAK ATTACK: an attack from 'hidden' (or against a truly unaware target) strikes true - +2 to hit, and a hit deals DOUBLE the damage its success-degree band yields - and consumes the hiding (emit the _.remove the same turn).
TRAPS ARE STATE, not prose. When the thief SPOTS a trap (Perception, or its own telegraph), author it into the room so it persists:
  _.insert('rooms.<id>.contents', {id:'<name>_trap', name:'<what it looks like>', kind:'trap', notes:'<mechanism and trigger>'});//spotted
DISARMING a spotted trap is a Lockpicking check (tools help; grade the DC by mechanism): success = _.assign('rooms.<id>.contents.<id>', {notes:'disarmed'});//made safe. A narrow failure jams it (still armed, now known temperamental); a severe failure (natural 1, or missed by 5+) SPRINGS it on the thief. An unspotted trap simply fires when triggered - that is what Perception was for.
LOCKS & POCKETS: locks fall to Lockpicking through the standard resolution (a snapped pick on a severe failure is a fair cost); lifting a purse or palming an object unseen is Stealth opposed by the mark's wits. Appraising loot at a glance - what is worth carrying, what is dross - is the thief's knowledge; let it inform narration.
TONE: the quiet trade is a set of tools the dungeon is indifferent to. Never steer the player toward or away from larceny; hiding, theft, and walking honestly through the front door are all legitimate - opportunities, never obligations.`,
};

/**
 * class.cleric — the user-chosen design: no pantheon (the faith is authored at chargen
 * and lives in the fiction + precepts), FAVOR is the god-as-faction at the canonical
 * key `factions.faith` (the applier's ±5 clamp and the standing renderer come free),
 * and favor shifts divine casting DCs. Divine Light rides the proven conjured-light
 * economy. Aliased to 'Priest' for saves predating the chargen rename.
 */
const CLASS_CLERIC: Cartridge = {
  id: 'class.cleric',
  title: 'The Called',
  trigger: { kind: 'class', match: ['Cleric', 'Priest'] },
  showSpells: true,
  showPrecepts: true,
  factions: ['faith'],
  rules: `\
The player character is a CLERIC - called by a god, power, or creed the PLAYER defined at character creation (there is no fixed pantheon; the faith's identity lives in the fiction and the precepts below). Adjudicate divine matters with these rules while that is true.
PRECEPTS (tracked - listed below): the tenets this faith demands. They are the cleric's roleplaying spine, not a leash - the player may uphold, strain, or break them; the god answers through FAVOR.
FAVOR (tracked - the 'faith' standing below): the god's regard, an integer the script clamps to -5..+5. Change it ONLY for a meaningful act that upholds a precept AT REAL COST (+1) or knowingly violates one (-1): _.add('factions.faith', 1);//reason. One point per act, never per turn; most turns move nothing. Gods see what mortals miss - witnesses are irrelevant.
DIVINE CASTING (the spell list below is authoritative - not your memory): routine, minor use of a known spell under calm conditions simply works. Risky, contested, hurried, or ambitious casting resolves through the standard action resolution as a Divinity check - and FAVOR moves the DC: at +3 or better the god is generous (-2 DC); at -1 or -2 the channel thins (+2 DC); at -3 or worse THE GOD IS SILENT - no spell answers until real amends are made in the fiction. A failed cast is an unanswered prayer (the moment is spent). A severe failure (natural 1, or missed by 5+) is DISPLEASURE: adjudicate an omen, a condition via _.insert('player.conditions', {name:'...', ticks:n}), or a precept-shaped complication - the god's answer, not raw damage.
ATTACK SPELLS in combat (when the faith grants such) resolve exactly like weapon attacks through the combat engine: WIS modifier + Divinity rank vs the target's Defense, damage from the success-degree bands with the spell's circle as its weapon class (circle 1 = Light, circle 2 = Medium, circle 3 = Heavy); a natural 1 or a miss by 5+ is DISPLEASURE as above. No spell auto-hits.
LIGHT (when known) rides the same tracked mechanic as all conjured light. On a successful cast emit:
  _.insert('inventory', {id:'divine_light_1', name:'holy radiance', fuel:20, lit:true, notes:'god-light - fades when spent'});//cast Light
The script burns it down and drives the Light line automatically - NEVER track its duration yourself. Recasting conjures a new one (bump the id: divine_light_2, ...); dismissing it early is _.remove('inventory', '<its id>').
LEARNING: new spells come from the faith - a shrine tended, a relic recovered, a revelation earned. When one is truly granted, record it: _.insert('player.spells', {id:'<snake_id>', name:'<Name>', circle:<1-3>});//granted at ... Higher circles cast at higher DCs with graver displeasure.
TONE: the god is not a quest-giver and the faith is not a plot. Precepts are the player's to keep or break; never nag about them, never steer toward piety or heresy, and let the god's silence be a real register.`,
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
  cartridges: [CLASS_FIGHTER, CLASS_THIEF, CLASS_MAGE, CLASS_CLERIC, REGION_DWARVEN_MINES],
};
