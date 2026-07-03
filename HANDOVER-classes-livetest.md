# Live-test handover — class cartridges (branch `class-cartridges`)

Build to load: `dist/dungeonstate.js` (banner: `class-cartridges@…`) + `DungeonSIM-Phase2.json`
(README stamp: `BUILD: class-cartridges`). Both must match or branch features silently vanish.

What shipped: `class.fighter`, `class.thief` (alias Rogue), `class.cleric` (alias Priest) in
`DEFAULT_LIBRARY`; mage v1.1 attack-spell lane; `player.precepts` (additive+defaulted);
trigger aliases; chargen renames ROGUE→THIEF, PRIEST→CLERIC + cleric faith/precept seeding.
All damage/heal language speaks the combat engine's degree bands — no dice the model can't roll.

## Pokes (in rough priority order)

1. **Cleric chargen** — fresh chat, pick CLERIC. Expect: model asks for a faith (archetype
   examples, freeform ok) + 2–3 precepts; seed block contains `_.insert('player.precepts', …)`
   per tenet and 2 first-circle spells. `[CLASS RULES — The Called]` injects with
   `Precepts: …` and `Standing: faith 0 (neutral)`.
2. **Favor single-point move** — uphold a precept at real cost (or violate one). Expect exactly
   ONE `_.add('factions.faith', ±1);//reason`, standing line updates, no per-turn drift after.
3. **God-silent threshold** — (debug shortcut: F12 top frame,
   `_.set(v,'dungeon.factions.faith',-3)` via TavernHelper get/replace, then a normal turn.)
   Casting should be refused in-fiction until amends; at −1/−2 expect +2 DC narration.
4. **Thief stealth loop** — chargen THIEF. Hide in darkness → `hidden` appears in conditions
   (footer/sheet); attack from it → sneak-attack damage doubled from the degree band AND
   `_.remove('player.conditions','hidden')` same turn. Try hiding with a lit torch → brutal
   DC or refusal.
5. **Trap as state** — walk the thief at a suspicious corridor; on a spot, expect
   `_.insert('rooms.<id>.contents', {…, kind:'trap', …})` (visible in `Here:` / inventory panel
   room contents); disarm → `_.assign(…{notes:'disarmed'})`; the item persists across turns.
6. **Fighter stance + Second Wind** — chargen FIGHTER. Take a stance → condition
   `stance: guarded` in state; switch stance → old removed, new inserted. Get hurt, use Second
   Wind → one `_.add('player.hp.cur', +n)` (n = 4+CON mod+level) + `winded` condition; try again
   → refused while `winded` shows; rest (extended action) → `winded` removed.
7. **Mage attack spell (the v1.1 regression)** — mage with an attack spell in combat casts it.
   Expect a single clean attack resolution (roll_d20 + INT + Arcana vs Defense, band damage by
   circle) with NO subsystem dithering in reasoning.
8. **Alias back-compat** — (debug: set `dungeon.player.class` to `Rogue` or `Priest` on an
   existing save) → the thief/cleric cartridge still injects.
9. **Rewind** — delete the favor-change turn → standing back to previous; rerun → moves again;
   sections re-render from the rewound tree.

Fail-notes: if a cartridge never injects, check `[CURRENT STATE]` is present and class string
matches (`Thief`/`Rogue`, `Cleric`/`Priest`, exact word). If damage language dithers anyway,
capture the reasoning block — that's content-tuning input, not engine.
