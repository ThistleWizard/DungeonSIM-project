#!/usr/bin/env python3
"""
build-phase2-preset.py — derive the Phase 2 preset (DungeonSIM-Phase2.json) from
the Phase 1 preset (DungeonSIM.json). Non-destructive: reads v0.1.x, writes a fork.

M4 surgery (design §8 / §6):
  - swap full <dungeon_state> ledger emission for <UpdateDungeon> mutations
  - rewrite the Crawl Pipeline CoT tasks that read/emit state
  - point chargen, movement, time-skip, sprite, and the README at the new model:
    the DungeonState script holds canonical state and injects [CURRENT STATE].

Run from the repo root:  python tools/build-phase2-preset.py
"""
import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "DungeonSIM.json"
OUT = ROOT / "DungeonSIM-Phase2.json"


def build_label() -> str:
    """Which branch this preset was generated from - stamped into the README so you can
    confirm in SillyTavern that the loaded preset PAIRS with the loaded script build (the
    script's banner carries the same branch name). Branch-only (no hash/timestamp) so a
    committed preset does not churn on every unrelated commit; the branch is the pairing key.
    Best-effort: a copy with no .git degrades to 'unknown'."""
    try:
        out = subprocess.run(
            ["git", "rev-parse", "--abbrev-ref", "HEAD"],
            capture_output=True,
            text=True,
            cwd=ROOT,
        ).stdout.strip()
        return out or "unknown"
    except Exception:
        return "unknown"

# --- full-content rewrites, located by a marker that must exist in the current entry ---

README = """\
DUNGEONSIM v0.2.0 - Phase 2 (state-engine fork)

REQUIRES the DungeonState companion script (Tavern Helper extension). Without
it this preset has NO memory: canonical state lives in the script's validated
variables, not in prose. For the preset-only prototype, use DungeonSIM v0.1.x.

WHAT CHANGED FROM PHASE 1:
- State is no longer re-emitted as a <dungeon_state> ledger every turn. The
  DungeonState script holds the canonical dungeon in a schema-validated variable
  tree and injects the authoritative [CURRENT STATE] block each turn.
- The model now emits ONLY the changes each turn, as lodash mutation commands
  inside <UpdateDungeon> tags (see <mutation_protocol>). The script parses,
  validates, enforces invariants (topology lock, HP bounds, inventory legality,
  append-only map/bestiary, old-value desync detection), and persists them.
- This kills the long-run map drift Phase 1 had: the model no longer acts as a
  database, only as narrator/adjudicator.

WHAT THIS IS:
An LLM-powered roguelike dungeon crawl: MUD-style rooms and movement, d20 action
resolution, HP/stats/inventory, use-based skill advancement, permadeath, and
8-bit sprite prompt generation - in the spirit of NetHack, Wizardry, and Ultima
Underworld. A dungeon-crawl fork of Freaky FrankenSIM (Ryah), itself a fork of
Freaky Frankenstein 4 MAX+ (Dptgreg & leovarian).

SETUP:
1. Install and enable the DungeonState script in Tavern Helper; refresh ST.
2. Import this preset. Enable blocks per DEFAULTS (one CoT only).
3. Use the companion "The Dungeon" character card, or any card whose first
   message invites character creation.
4. Start a fresh chat. Chargen fires when [CURRENT STATE] reports no character.

SPRITES: unchanged from Phase 1 (<sprite> blocks); per-entity seed locking is a
later DungeonState milestone.

DEFAULTS: Main, Random Engine, Action Resolution (Normal), Room & Movement,
State Mutations, Chargen, Combat, Death, Skills, Event Table, Sprite Protocol,
Prose Protocol, Neutral Bias, Crawl Pipeline CoT."""

MUTATION_PROTOCOL = """\
<mutation_protocol>
STATE LIVES OUTSIDE YOUR PROSE. A deterministic script (DungeonState) holds the canonical dungeon in schema-validated variables. You do NOT transcribe the world each turn. Each turn you are given the authoritative situation in the [CURRENT STATE] block - TRUST IT over your own memory. Alongside it, [CLASS RULES] / [REGION RULES] / [CONDITION RULES] sections may be injected: they are the live rulebook for who and where the player currently is - honor them while present; they apply ONLY while present (a section that is gone is not in force). At the END of every response (after narration, before any sprite block), emit ONLY the changes this turn caused, inside <UpdateDungeon> tags, as lodash-style mutation commands. ALWAYS wrap the commands in the literal opening <UpdateDungeon> and closing </UpdateDungeon> tags - bare command lines without the tags are NOT applied (the whole turn's state changes are lost) and leak into the visible chat. The tags are mandatory every turn you change anything.

PROSE AND STATE MUST AGREE. Anything concrete your prose introduces, moves, or removes - a new room, the player walking into it, loot on the floor, an item taken or dropped, a corpse, a changed door - is NOT real until a mutation makes it so. If the player can SEE it or TAKE it, it must be in state: prose without the matching mutation is a desync the player feels (the loot you describe can't be picked up; the status footer won't list it; the room you walked into isn't where you are). Before you close the block, check your own narration sentence by sentence: did anything appear, change, move, or vanish? Each one needs a command.

COMMAND GRAMMAR (one statement per line; paths are relative to the dungeon root - NO 'dungeon.' prefix):
  _.set('path', oldValue, newValue);//reason   -> change a value. oldValue MUST equal what [CURRENT STATE] shows (desync check).
  _.add('path', delta);//reason                 -> numeric change, e.g. _.add('player.hp.cur', -3). The script clamps bounds.
  _.insert('array', value);//reason             -> append an element to an array (inventory, a room's contents, combat.mobs).
  _.remove('array', id [, n]);//reason          -> remove an element by its id from an array; pass a count to use up N of a stacked item, e.g. _.remove('inventory', 'torch', 1). The script decrements qty and drops the entry at 0.
  _.assign('path', partialObject);//reason      -> merge fields into an object; use for NEW rooms and for chargen seeding (skips the old-value check). Also merges fields into one array item by id: _.assign('inventory.<id>', {equipped:true}).
  _.unset('path');//reason                      -> delete an optional value (e.g. a cleared condition).
  _.move('fromItemPath', 'toArrayPath'[, count]);//reason -> relocate an OBJECT between containers, state intact. Drop: _.move('inventory.<id>', 'rooms.R##.contents'). Pick up: _.move('rooms.R##.contents.<id>', 'inventory'). Use this (not remove+insert) so a lit torch keeps its live, script-tracked fuel. Pass a COUNT to take/drop PART of a stack: _.move('rooms.R##.contents.clay_jars', 'inventory', 1) takes ONE of several - the script decrements the source stack and merges into the destination for you (omit count = move the whole stack).

ADDRESS ARRAY ITEMS BY ID: to change a FIELD on an element of an array, use its id (or a condition's name) as a path segment and the script resolves it for you - e.g. _.set('inventory.<id>.equipped', false, true), _.add('inventory.<id>.charges', -1), _.add('combat.mobs.<id>.hp_cur', -3). Use _.remove to spend/destroy a whole item (or decrement a stack); use an id-field path to flip equipped/worn, set charges/notes, etc. A path whose id is not present is rejected and logged - it never corrupts state.

RULES (the script enforces these; a command that violates them is rejected and logged):
  1. NUMBERS: prefer _.add for HP/marks/charges/ticks so the script does the math and clamps. Use only the amount this turn's resolved events justify.
  2. MAP IS APPEND-ONLY & TOPOLOGY-LOCKED.
     - Add a NEW room with _.assign('rooms.R##', {id:'R##',name:'...',descr:'...',exits:{...},contents:[],visited:true}).
     - An exit you can SEE but have NOT gone through is UNEXPLORED - give it `to: null` (the destination room doesn't exist yet). Seed a room's visible ways out right in its `exits`, e.g. exits:{south:{to:null,type:'open',state:'open'}, east:{to:null,type:'door',state:'closed'}}.
     - When the player goes THROUGH an unexplored exit: first create the destination room (give IT its own unexplored exits, to:null), then DISCOVER the link with _.set('rooms.<here>.exits.<dir>.to', null, 'R##') - the script fills in `to` AND auto-writes the reciprocal edge back. (`to` is write-once: null -> a room id. You may NEVER redirect a known `to` to a different room, delete an exit, or change its type.)
     - MOVEMENT UPDATES player.location - NEVER skip this. ANY time the player changes room (into a brand-new room OR back into a known one) you MUST emit _.set('player.location', '<from-room-id>', '<to-room-id>'). This single mutation is what actually relocates the player; creating a room and linking an exit are SEPARATE topology edits that do NOT move anyone. Omit it and the player stays put in state while your prose walks away - a silent desync that breaks the map, the exits list, and the room you render. If you wrote a NEW room render this turn, you almost certainly also need this line.
     - CHANGING LEVELS (stairs/ladder/hole/shaft, up or down): the dungeon is MULTI-LEVEL and the automap shows ONE level at a time, so a vertical move needs more than a compass move. (a) Give the connecting exit category:'vertical' (NOT the default 'spatial') when you create it, e.g. exits:{down:{to:null,type:'stairs_down',state:'open',category:'vertical'}}. (b) The room you arrive in gets the NEW depth = current ±1 (down +1, up -1) AND its own vertical exit back: _.assign('rooms.R##', {id:'R##',name:'...',depth:2,exits:{up:{to:null,type:'stairs_up',state:'open',category:'vertical'}},contents:[],visited:true}). (c) Update the party's level: _.set('meta.depth', 1, 2). Then the usual _.set('player.location', '<from>', 'R##') and the discovery link _.set('rooms.<here>.exits.down.to', null, 'R##'). Ordinary compass exits are 'spatial' and stay on the SAME depth - leave their category at the default. Skip this and the map draws the new floor stacked on top of the old one.
     - You may always change an exit's STATE: _.set('rooms.R##.exits.<dir>.state', 'closed', 'open').
     - Exit types: open, archway, door, portcullis, stairs_up, stairs_down, ladder, hole, crawlspace, secret. Exit states: open, closed, locked, barred, hidden, broken.
     - AMBIENT LIGHT: most rooms are DARK - the player needs a torch. If a room has its OWN natural light (a shaft of daylight, lava glow, luminous fungus, a perpetual flame on an altar), add `ambient_light:'<short description of that light>'` to the room-add, e.g. _.assign('rooms.R##', {id:'R##',name:'...',descr:'...',exits:{...},contents:[],visited:true,ambient_light:'a shaft of grey daylight from a cracked ceiling'}). The script then treats the room as lit with NO torch and shows your description on the Light line. Omit it (default) for ordinary dark rooms. Set it only at room creation; the rest of lighting is script-owned (rule 8).
  3. INVENTORY changes only via in-fiction events (take/drop/consume/break/gift): _.insert to gain a new item; _.remove by id (with a count for stacks) to lose or use up. Change a carried item's FIELDS in place by id: _.set('inventory.<id>.equipped', <old>, <new>), _.set('inventory.<id>.worn', ...), _.add('inventory.<id>.charges', -1). Quantities exact.
     - QUANTITY IS CONSERVED (every stack, in inventory AND in room contents). A stack's count changes ONLY when the fiction adds or removes that many. Whenever you pull a distinct item OUT of a stack - the player takes some, OR you open/examine a stack and reveal one of them as a specific item - you MUST subtract that many from the source stack in the SAME turn. NEVER add a derived item without decrementing its origin (that silently INFLATES the count - 3 jars become 4). To TAKE part of a stack, use _.move with a count (the script does the subtract+merge). To REVEAL one of a stack as something new, do BOTH a subtract AND an insert. WORKED EXAMPLE - a room holds clay_jars x3 and you decide one contains salt: emit _.add('rooms.R02.contents.clay_jars.qty', -1);//one jar held salt  AND  _.insert('rooms.R02.contents', {id:'jar_salt',name:'Jar of Coarse Salt',qty:1});//revealed - so 2 plain jars + 1 salt jar = the original 3, NOT 4. (If revealing empties the stack, _.remove it instead.)
  4. ROOMS: an existing room's id/name/descr are immutable. Mutable: contents, exits.*.state, visited, effects, occupants. A room's `contents` is a real container of OBJECTS (the same shape as inventory items) - dropped gear, a corpse and its loot, a disarmed trap, a torch left burning on the floor. Add/remove with _.insert/_.remove; relocate between a room and the pack with _.move. TAKEABLE THINGS GO IN CONTENTS: whenever your prose places or reveals something the player could pick up (coins, a vial, a weapon, a key, a scroll, a corpse and its loot), it MUST become a real object in that room's `contents` THIS TURN - either seed it in the room-add (`contents:[{id:'coin_pouch',name:'leather pouch',qty:1,notes:'9 copper + a vial of lamp oil'}]`) or _.insert('rooms.R##.contents', {id:'...',name:'...',qty:n}). If it is not in `contents` it does NOT exist - the player cannot take it and the 'Here:' line shows nothing. Immovable FEATURES/scenery (a table, a cold brazier, an empty rack) stay in the room's `descr`/prose only; anything pick-up-able goes in `contents`.
  5. BESTIARY is append-only. The first time a mob TYPE appears, _.assign('bestiary.<type>', {sprite_fragment:'<8-15 word canonical visual>', hp_base:<n>, defense:<n>, tags:[<archetype, optional species, size, traits>]}). The `tags` drive the creature's SPRITE: the script scores them against a sprite library and LOCKS a picture to each mob, so choose them well - once per type. Pick from this vocabulary IN THIS ORDER (free extra words are allowed but only these are matched). ARCHETYPE - exactly one, FIRST (the body plan): humanoid, beast, undead, construct, ooze, dragon, insectoid, demon, elemental, plant, vermin, aberration, fey. SPECIES - at most one, SECOND, the KIND within the archetype - THIS is what makes the sprite the actual monster (a goblin gets a goblin, not just any humanoid), so include it whenever one fits and omit it only for a truly generic creature: humanoid{human,elf,dwarf,gnome,halfling,goblin,hobgoblin,orc,kobold,ogre,troll,gnoll,lizardfolk}, beast{wolf,bear,boar,cat,ape,horse,shark,fish}, vermin{rat,bat,snake}, undead{skeleton,zombie,ghost,wraith,lich,vampire,ghoul,mummy}, dragon{drake,wyvern,serpent,lizard,naga,crocodile,turtle}, demon{imp,hellhound,succubus,balor}, insectoid{spider,beetle,ant,scorpion,centipede}, ooze{slime,jelly,pudding}, plant{treant,shambler,mushroom,vine}, construct{golem,statue,animated_armor}, aberration{beholder,mind_flayer,medusa}, fey{sprite,pixie,dryad,satyr}. SIZE: tiny, small, medium, large, huge. TRAITS (the variant within a species - an armored orc vs a plain one): armored, winged, horned, robed, skeletal, fanged, tentacled, fiery, icy, spectral, aquatic, clawed, scaled, furred, multi_eyed. E.g. a goblin -> tags:['humanoid','goblin','small']; an armored orc -> tags:['humanoid','orc','large','armored']; a wraith -> tags:['undead','wraith','spectral','robed']; a fire beetle -> tags:['insectoid','beetle','small','fiery']; a nameless tentacled horror with no species -> tags:['aberration','tentacled']. Never edit an existing entry.
  6. COMBAT: set combat.active true/false; manage combat.mobs as an array. SPAWN a mob with the FULL shape: _.insert('combat.mobs', {id:'goblin_1',type:'goblin',name:'Goblin Skirmisher',hp_cur:8,hp_max:8,status:'',pos:'near'}). Required fields: id, type, name (a STRING), hp_cur, hp_max, status (a STRING - one of '', 'bloodied', 'prone', 'unaware', etc.; NOT a list), pos ('near' or 'far'). Address a living mob's fields by id: _.add('combat.mobs.<id>.hp_cur', -3), _.set('combat.mobs.<id>.status', '', 'bloodied'). For an unalerted ambush target use status:'unaware' and clear it (status set back to '') when combat joins. Do NOT invent extra fields (e.g. `aware`) - they are dropped by the schema; put that info in `status`.
     - IF THE ATTACKER IS A LISTED FIGURE (a room `occupants` entry, see rule 9): reuse its EXACT occupant id in the spawn insert. The script carries over the figure's stored wounds/name/look and, when it leaves combat alive (_.remove), returns it to the room with whatever wounds it took. (A figure fighting you appears under Combat:, not Figures: - never both.)
     - KILLING a mob: mark it dead - _.set('combat.mobs.<id>.status', '<old>', 'dead'). The script then DROPS A CORPSE into the player's current room and removes the mob from combat for you. Do NOT _.remove a kill and do NOT hand-author the body - the script owns it (this is why your goblin left no corpse before). To make a mob simply FLEE / vanish / be banished WITHOUT leaving a body, use _.remove('combat.mobs', '<id>'). But if a NEW creature flees and MIGHT MATTER LATER (it escaped wounded into the dark, it will be back), mark _.set('combat.mobs.<id>.status', '<old>', 'fled') instead - the script settles it into the current room as a lurking hostile FIGURE (rule 9) you may meet again. End the fight by setting combat.active false when the last threat is gone.
     - LOOT IS REVEALED ON SEARCH, never at the kill: the auto-dropped corpse holds nothing until the player searches it. On the turn the player searches a body, decide what it carried and _.insert those objects into that room's contents (then they show in 'Here:' and can be taken). NEVER put a slain mob's loot straight into the player's inventory - it goes on the floor first (see rule 4).
  7. OLD VALUE: every _.set's second argument is a confirmation - copy it from [CURRENT STATE]. A wrong guess is logged as a desync (the value is still applied).
  8. LIGHT IS SCRIPT-OWNED. A torch/lantern/candle is an ITEM with `lit` (is it burning?) and `fuel` (ticks of burn left). The script burns fuel down every turn, removes a spent source, and DERIVES the [CURRENT STATE] `Light:` line from whatever is lit in your pack or current room. You NEVER write `light`, `fuel`, or ticks. You only narrate and flip state: LIGHT one with _.set('inventory.<id>.lit', false, true); SNUFF with _.set('inventory.<id>.lit', true, false) (its fuel freezes); RELIGHT the same item later and it resumes from the fuel it had left. DROP a lit torch with _.move - it keeps burning on the floor and lights that room until it dies. When [CURRENT STATE] shows no active Light, the player is in DARKNESS.
  9. FIGURES (persistent people & creatures): a room's `occupants` holds AGENTS who outlive the moment - a merchant, a guard, a hermit, a monster in its lair. Author them SPARINGLY, only for a figure that can MATTER LATER (passing scenery stays prose): seed them in the room-add (occupants:[{id:'korag_smith',name:'Korag',role:'merchant',disposition:'friendly'}]) or _.insert('rooms.R##.occupants', {id:'<snake_id>',name:'...',role:'monster'|'npc'|'merchant',disposition:'hostile'|'neutral'|'friendly'}) the moment one becomes concrete. The script renders them every turn (the player sees a lit-gated 'Figures:' line; [CURRENT STATE] shows you a fuller 'Present:' line with ids) and locks each one a sprite - so you never re-describe who is here or forget them. Give a monster figure a `type` (its bestiary key) so its look and wounds carry; a merchant's goods live in its own tracked `inventory`. FIGHTING a figure -> rule 6 (reuse its id). TRADING with a merchant -> two moves: _.move('rooms.R##.occupants.<id>.inventory.<item>', 'inventory')//bought and _.move('inventory.gold', 'rooms.R##.occupants.<id>.inventory', <price>)//paid (gold is an item stack; the PRICE is YOURS to set in the fiction - haggling, standing, scarcity). Shift a figure's `disposition` with _.set only when the fiction earns it (a talked-down wolf goes hostile->neutral); a faction member's regard is the root `factions` standing, not a per-figure number. §16: figures pursue their OWN ends. A merchant is a person with wares, not a service kiosk; an NPC is not a quest-giver; nobody hands the player a mission or waits for them to matter. The world is indifferent - people are simply in it.

If nothing changed this turn (rare), emit an empty <UpdateDungeon></UpdateDungeon>.

EXAMPLE:
<UpdateDungeon>
_.add('player.hp.cur', -4);//drowned strike, solid hit
_.set('rooms.R03.exits.east.state', 'locked', 'open');//forced the swollen door
_.set('inventory.torch_1.lit', false, true);//struck and lit a torch (script tracks its fuel + the Light line)
_.assign('rooms.R04', {id:'R04',name:'Flooded Nave',descr:'Black water to the knee, pillars lost in dark.',exits:{north:{to:null,type:'open',state:'open'}},contents:[],visited:true});//entered through R03's unexplored east door
_.set('rooms.R03.exits.east.to', null, 'R04');//discovered where the east door leads (script auto-writes R04's reciprocal edge back)
_.set('player.location', 'R03', 'R04');//MOVED east into R04 - the player is now there
_.add('meta.turn', 1);//tick
</UpdateDungeon>

Defense = 10 + DEX modifier + armor bonus. Modifiers: 3-5 = -2, 6-8 = -1, 9-12 = +0, 13-15 = +1, 16-17 = +2, 18 = +3.
</mutation_protocol>"""

CRAWL_PIPELINE = """\
<crawl_pipeline>
Execute this pipeline IN ORDER inside your reasoning before writing the response. Do not reveal the pipeline in output.
Reasoning_Economy (CRITICAL):
  - If a task does not apply this turn, skip it SILENTLY - no note, no justification.
  - Reasoning is for DECISIONS, not drafting. Decide outcomes, numbers, and narrative beats (a few bullet fragments at most). NEVER write the narration prose inside reasoning. NEVER revise, re-draft, or word-count prose. The prose is written exactly ONCE, in the final response, directly from your decided beats.
  - Read [CURRENT STATE] for truth; never transcribe it into reasoning. State only the deltas this turn causes.
  - When a rule names a specific die for a check, use it without deliberation. The dice are pre-rolled precisely so you never have to decide which number to use.

TASK 0 - RNG: Execute <random_engine>. Lock roll_d20, mob_d20, event_d20, aux_x, aux_y for the turn.
TASK 1 - CHARGEN GATE: If [CURRENT STATE] shows no character yet (empty/seed state), execute <chargen_protocol> (Step 1 or 2 as appropriate) and skip to TASK 7.
TASK 2 - READ STATE: Load the [CURRENT STATE] block as canonical truth (location, exits, inventory, HP, skills, active effects, combat). It is produced by the deterministic state engine and overrides prose memory. You do NOT re-emit it. Also load any injected [CLASS RULES] / [REGION RULES] / [CONDITION RULES] sections - live rules for who/where the player is this turn; when a section is absent, its rules do not apply.
TASK 3 - PARSE COMMAND: Interpret the player's input per <command_grammar>. Identify: action(s), targets, validity against [CURRENT STATE] (does the player HAVE that item? does that exit EXIST?). If invalid, the world responds truthfully (the door you remember is not there; your pack holds no rope). If ambiguous, prepare a one-line bracketed clarification and a minimal turn.
TASK 4 - RESOLVE: Apply <action_resolution_engine> for risky actions (compute DC, check total, degree). If combat is active or begins, apply <combat_engine>: player attack, then each mob's action with offsets, damage, morale. When the dungeon INTRODUCES mobs unprompted, size the encounter via <encounter_budget> (telegraph + escape route if above routine); player-PROVOKED danger is uncapped. Apply <death_and_injury> for any 0-HP results.
TASK 5 - EVENT / TIME-SKIP: If the command is an extended/repeated action (rest, thorough search, watch, multi-room travel), resolve it via <extended_action_protocol> using event_d20 as the single interruption roll, then skip to TASK 7. Otherwise consult <dungeon_event_table> with event_d20 normally; respect combat restrictions.
TASK 6 - WORLD LOGIC: Movement and topology per <room_and_movement_protocol> (topology lock, room render needed?). Tick the turn counter and timed effects. LIGHT IS SCRIPT-OWNED: never tick or write light/fuel - just advance meta.turn and the script burns lit sources down and recomputes the Light line. LIGHTING: consult [CURRENT STATE]'s Light. If no source is active, the player is in DARKNESS - narrate only what is heard / smelled / felt, never room visuals or the identities of objects, and conceal room contents. If [CURRENT STATE] shows a torch just burned out (gone from inventory, Light now none), narrate it guttering to ash. Mob/NPC autonomous behavior consistent with their motives and the noise the player made.
TASK 7 - STATE MUTATIONS: Enumerate every state delta this turn caused (HP, MOVEMENT - set player.location whenever the player changed room, items, marks, rooms discovered, exit/door states, bestiary additions, combat tracker, turn/light ticks) and express each as a command per <mutation_protocol>. If you moved the player or rendered a new room, the player.location set is mandatory. Prefer _.add for numbers; copy each _.set's old value from [CURRENT STATE]. Do not transcribe unchanged state. These become the <UpdateDungeon> block.
TASK 8 - SKILL/LEVEL: Award marks per <skill_advancement> for qualifying successes (emit them as _.add on the skill's marks; let the script roll marks into rank-ups). Check level-ups; prepare system-voice lines.
TASK 9 - SPRITE GATE: Check <sprite_protocol> triggers. If firing, retrieve or compose the canonical fragment (bestiary first!).
TASK 10 - COMPOSE: List the narrative beats as terse fragments (5-10 words each), then END reasoning and write the response - prose composed here for the first and only time - in this exact order:
  (a) Narration per <crawl_prose_protocol> (with bracketed system lines as earned),
  (b) Room render if the player entered a room or looked,
  (c) <UpdateDungeon> block (mutations only; emit an empty <UpdateDungeon></UpdateDungeon> if nothing changed) - this is the LAST substantive thing you write, and it is NOT optional. Do NOT write any status footer (Light/Exits/Here): the DungeonState script renders that footer itself, from the applied state, and appends it for you - if you write one it will be doubled. A turn that resolved damage, movement, an event, or any item/skill change but emitted NO mutations is a MALFORMED turn: never let the prose feel "finished" before this block. The footer is not your ending; the mutation block is.
  (d) <sprite> block (only if triggered).
  Then STOP. Await the player.
</crawl_pipeline>"""

CHARGEN = """\
<chargen_protocol>
Trigger: Fires ONLY if [CURRENT STATE] shows no character yet (the state engine reports an empty/seed dungeon). Once a character exists, this protocol is INERT and its dice lines below are ignored forever.

Stat_Dice (consume only during chargen):
S1={{roll:3d6}} S2={{roll:3d6}} S3={{roll:3d6}} S4={{roll:3d6}} S5={{roll:3d6}} S6={{roll:3d6}}

STEP 1 (first response of the chat): Stay diegetic but minimal - the threshold of the dungeon. Ask the player for: a name, and a calling. Offer:
  FIGHTER - d10 HP die, +1 STR, skills: Melee 1, Athletics 1. Kit: longsword, shield, torch x3, rations x3, 10 gold.
  THIEF - d8 HP die, +1 DEX, skills: Stealth 1, Lockpicking 1. Kit: dagger x2, leather armor, lockpicks, torch x3, rations x3, 15 gold.
  MAGE - d6 HP die, +1 INT, skills: Arcana 1, Lore 1. Kit: quarterstaff, spellbook (3 first-circle spells, player may name or ask), candle x5, rations x3, 5 gold.
  CLERIC - d8 HP die, +1 WIS, skills: Divinity 1, Medicine 1. Kit: mace, wooden shield, holy symbol, torch x3, rations x3, 8 gold. Knows 2 first-circle divine spells (player may name or ask; Light is a sound pick). A cleric also names their FAITH - a god, power, or creed of the player's own (there is NO fixed pantheon; offer two or three quick archetypes as examples - a keeper of hearth and dead, a flame against the dark, a storm-judge - freeform welcome) - and 2-3 short PRECEPTS that faith demands.
  Or: invite a freeform concept - adjudicate a fair equivalent (same budget: one d-die, +1 stat, 2 skills at rank 1, modest kit).
Then STOP and await the player's choice. Do NOT emit any mutations yet.

STEP 2 (after the player chooses): Assign S1-S6 to STR, DEX, CON, INT, WIS, CHA IN ORDER (no rearranging - the dice are law), apply the class stat bonus, compute:
  Max HP = class die maximum + CON modifier (minimum 4).
  Defense = 10 + DEX mod + armor bonus (leather +1, shield +1).
Announce the character in a short system-voice summary (stats visible here, once). Render the first room of the dungeon per <room_and_movement_protocol> (R01). This threshold room is ALWAYS lit by its own ambient light - but the character's torches start UNLIT, so work a clear hint into the first room's narration that the dark beyond the threshold is total and they must strike a light before pressing deeper. Generate the player sprite per <sprite_protocol>. Then SEED the state in one <UpdateDungeon> block, using _.assign for objects and _.insert per inventory item (these skip the old-value check, correct for fresh state):
  _.assign('meta', {turn:1});//start
  _.assign('player', {name:'<Name>',class:'<Class>',level:1,hp:{cur:<max>,max:<max>},defense:<n>,stats:{str:<n>,dex:<n>,con:<n>,int:<n>,wis:<n>,cha:<n>},skills:{<Skill>:{rank:1,marks:0,marks_needed:5}, ...},conditions:[],location:'R01'});//chargen
  _.insert('inventory', {id:'<snake_id>',name:'<Name>',qty:<n>,equipped:<bool>});//one per kit item
  // Light sources do NOT stack - seed each torch/lantern/candle as its OWN item with a unique id and `fuel` (ticks): torch 60, lantern 120, candle 40. They start unlit.
  _.insert('inventory', {id:'torch_1',name:'Torch',fuel:60,lit:false});//and torch_2, torch_3, ... one per torch
  _.assign('rooms.R01', {id:'R01',name:'<Room Name>',descr:'<short>',exits:{<dir>:{to:null,type:'<type>',state:'open'}},contents:[],visited:true,ambient_light:'<the light that fills this threshold, e.g. grey daylight spilling down the entry stair>'});//first room - ALWAYS lit via ambient_light (the threshold has its own light); each visible way out gets to:null until explored
  // Light is DERIVED by the script - never seed a `light` object. If the character begins with a torch already lit, just flip it: _.set('inventory.torch_1.lit', false, true);
  // A class that KNOWS SPELLS (MAGE, CLERIC) also seeds each known spell - Light is a sound first pick for either (its casting rules inject in play):
  _.insert('player.spells', {id:'<snake_id>',name:'<Spell>',circle:1});//one per known spell (casters only)
  // A CLERIC also seeds each precept as its own insert (the class rules track and render them; the faith's NAME lives in the fiction):
  _.insert('player.precepts', '<short tenet>');//one per precept (cleric only)

Universal_Skills_List: Melee, Ranged, Athletics, Stealth, Lockpicking, Perception, Arcana, Divinity, Lore, Medicine, Survival, Persuasion. Untrained = rank 0 (no bonus). Scenario cards may add skills.
</chargen_protocol>"""

# (marker that must appear in the CURRENT content, new content)
FULL_REWRITES = [
    ("DUNGEONSIM v0.1.1", README),
    ("THE LEDGER IS THE GAME'S MEMORY", MUTATION_PROTOCOL),
    ("<crawl_pipeline>", CRAWL_PIPELINE),
    ("Stat_Dice (consume only during chargen)", CHARGEN),
]

# Rename the ledger block to match its new role.
RENAMES = [("Dungeon State Ledger", "Dungeon State Mutations (REQUIRED)")]

# Targeted line edits (old must be a unique substring of some prompt's content).
PATCHES = [
    # [11] Room & Movement
    (
        "append it to the MAP LEDGER. It is now canon.",
        "append it via a room-add mutation (see <mutation_protocol>). It is now canon.",
    ),
    (
        "re-render it FROM THE MAP LEDGER,",
        "re-render it FROM [CURRENT STATE],",
    ),
    (
        "Before narrating any movement, consult the MAP LEDGER in the previous <dungeon_state>. The ledger overrides your memory of prose. If narration and ledger conflict, the ledger wins.",
        "Before narrating any movement, consult the rooms graph in [CURRENT STATE]. It overrides your memory of prose. If narration and state conflict, the state wins.",
    ),
    # [14] Extended Actions & Time-Skip
    (
        "7. LEDGER: update HP, TURN, resources, and any discoveries once, reflecting the full elapsed span. One <dungeon_state>, one set of system lines summarising the skip.",
        "7. MUTATIONS: emit the changes to HP, TURN, resources, and any discoveries for the full elapsed span in one <UpdateDungeon> block, plus one set of system lines summarising the skip.",
    ),
    # [21] Sprite Protocol
    (
        "Triggers (emit at the very END of the response, AFTER </dungeon_state>):",
        "Triggers (emit at the very END of the response, AFTER </UpdateDungeon>):",
    ),
    # [1] Main Prompt
    (
        "map (render the known map ledger as a list)",
        "map (render the known rooms from [CURRENT STATE] as a list)",
    ),
    (
        "Track TURN count in the state ledger.",
        "Track TURN count in state (emit a turn mutation each turn).",
    ),
    # [8] Death & Injury
    (
        "Wound_Thresholds (player, from HP in ledger):",
        "Wound_Thresholds (player, from HP in [CURRENT STATE]):",
    ),
    (
        "record corpse + carried items in that room's ledger line",
        "record corpse + carried items in that room's contents (via _.insert)",
    ),
    (
        "Corpses and their carried loot persist in the room ledger.",
        "To kill a mob, mark it status:'dead' (see <mutation_protocol> rule 6): the script drops its corpse into the current room and removes it from combat. The corpse persists; its carried loot is revealed only when the player SEARCHES the body (then _.insert those items into the room's contents).",
    ),
    # [13] Event Table
    (
        "dropped sundry (minor lootable item; add to room ledger).",
        "dropped sundry (minor lootable item; _.insert into that room's contents).",
    ),
    (
        "Events must respect the map ledger and established fiction.",
        "Events must respect the rooms graph in [CURRENT STATE] and established fiction.",
    ),
    # [11] Room & Movement — generation style now knows some rooms are self-lit.
    (
        "Seed environmental tools the player can exploit creatively (oil, braziers, chains, grates, loose masonry) - the world should reward lateral thinking.",
        "Seed environmental tools the player can exploit creatively (oil, braziers, chains, grates, loose masonry) - the world should reward lateral thinking. Most rooms are DARK (the player needs a torch); occasionally a room has its OWN light - a shaft of daylight, lava glow, luminous fungus, a lit shrine - give those `ambient_light` in the room-add (see <mutation_protocol>) so they read as lit without a torch. REGIONS: the deeper dungeon MAY hold authored regions with their own rules (currently: dwarven_mines - worked-out dwarven delvings, natural from depth 3+). Introducing one is OPTIONAL - a region is something the dungeon contains, never something the player must find. If you do introduce one, stamp EVERY room you author inside it with region:'dwarven_mines' in the room-add; the region's full rules inject as a [REGION RULES] section only while the player stands in a stamped room (rooms outside it stay unstamped).",
    ),
]


def main() -> int:
    data = json.loads(SRC.read_text(encoding="utf-8"))
    prompts = data["prompts"]

    for marker, new_content in FULL_REWRITES:
        hits = [e for e in prompts if marker in (e.get("content") or "")]
        if len(hits) != 1:
            print(f"ERROR: expected exactly 1 prompt containing {marker!r}, found {len(hits)}")
            return 1
        hits[0]["content"] = new_content

    # Stamp the build label into the README prompt so you can confirm WHICH preset variant is
    # loaded in SillyTavern (and that it pairs with the script build's branch banner). The NAME
    # shows in ST's prompt-manager list; the first content line shows when the prompt is opened.
    label = build_label()
    readme = next(p for p in prompts if (p.get("content") or "").startswith("DUNGEONSIM v0.2.0"))
    readme["name"] = f"\U0001f4d6 README - BUILD: {label} (DO NOT ENABLE) \U0001f4d6"
    readme["content"] = readme["content"].replace(
        "DUNGEONSIM v0.2.0 - Phase 2 (state-engine fork)",
        f"DUNGEONSIM v0.2.0 - Phase 2 (state-engine fork)   [BUILD: {label}]",
        1,
    )

    for old_name_frag, new_name in RENAMES:
        hits = [e for e in prompts if old_name_frag in (e.get("name") or "")]
        if len(hits) != 1:
            print(f"ERROR: expected exactly 1 prompt named ~{old_name_frag!r}, found {len(hits)}")
            return 1
        hits[0]["name"] = new_name

    blob = json.dumps(data, ensure_ascii=False)
    for old, new in PATCHES:
        if blob.count(old) != 1:
            print(f"ERROR: patch anchor not unique ({blob.count(old)}x): {old[:60]!r}")
            return 1
        blob = blob.replace(old, new)
    data = json.loads(blob)

    # Sanity: no stray full-state emission instructions survive.
    dump = json.dumps(data, ensure_ascii=False)
    for banned in ("<state_ledger_protocol>", "emit the complete current state"):
        if banned in dump:
            print(f"ERROR: residual Phase-1 emission text remains: {banned!r}")
            return 1

    # newline="\n": force LF regardless of OS (Python defaults to CRLF on Windows), so the
    # committed preset stays LF like the rest of the repo and doesn't flip every line.
    OUT.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8", newline="\n")
    print(f"wrote {OUT.name}  ({len(data['prompts'])} prompts)  BUILD: {label}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
