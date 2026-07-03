# Session handoff — after §13 cartridges shipped (2026-07-02)

## Where we just landed

**§13 cartridge system v1 is DONE: built, live-verified in ST, merged to `main` (`843a896`),
pushed.** All six handover tests passed — class cartridge at chargen, Light spell riding the
script-owned light economy, region load / self-perpetuation / round-trip, faction standing
(single-point change, persistence, clamp), rewind consistency, and §16 tone. The `cartridges`
branch is deleted (local + remote). CLAUDE.md §13 status and Design §15 are marked live-verified.
211 tests pass, typecheck clean.

**Repo state:** `main` is the single stable line. Live branches: `main`, `m9-cabinet` (built,
awaiting live-verify), `resolution-philosophy` (parked — the §17 narrative preset tuning; still
held until play proves it's needed).

**One deferred v1.1 CONTENT follow-up (not engine, not a blocker):** `CLASS_MAGE.rules` in
`src/library.ts` doesn't pick a lane for offensive spells in combat, so the model burned a lot of
reasoning and fudged numbers adjudicating Magic Missile (auto-hit vs Arcana check). Fix is one
line — see the "content buildout" section below; fold it in when the class content gets a pass.

## Immediate next task — LIVE-VERIFY THE CABINET (M9)

This is the next thing to do in ST.

1. `git checkout m9-cabinet`
2. Read **`HANDOVER-cabinet-livetest.md`** (on that branch) — it has the 8-poke live checklist.
3. `npm run build:script`, load `dist/dungeonstate.js`, load the matching stamped preset
   (`BUILD: m9-cabinet` — the preset branch stamp must match the script branch, or branch
   features silently misfire).
4. Work the 8 pokes: toggle default-OFF, the Cabinet button + `/cabinet`, `#sheld` rehome +
   fail-safe restore on disengage, the ≥1024px desktop breakpoint / mobile fallback, M8-panel
   mutual exclusion, per-turn + rewind refresh, and exact-restore when toggled off.
5. **The known risk** is M9's whole reason for being last: it's the only milestone that couples to
   ST internals (it REPARENTS `#sheld` rather than mirroring). Watch for ST-version seam drift —
   the spike harness passed headless, but live DOM is the real test. If rehoming ever fails it must
   fail SAFE (chat stays usable, panel just doesn't mount).
6. On pass: mark live-verified (CLAUDE.md M9 + Design), merge `m9-cabinet` → `main`, delete branch.
   Expect a real 3-way merge (main moved under it — same drill we just did for cartridges: hand-
   resolve source, REGENERATE the preset via `python tools/build-phase2-preset.py`, never hand-
   merge the JSON; then `npm test` + `npm run typecheck` before committing).

That completes the shippable Gold Box core (M1–M9).

## After the cabinet — the direction (user's call, 2026-07-02)

Once the cabinet is in, the work shifts from ENGINE to CONTENT + POLISH. The systems are built;
now they get fed. Rough shape, not committed order:

1. **Content buildout on the cartridge system** (this is where the §13 investment pays off —
   library growth is pure data + preset text, ZERO engine change):
   - **Classes** — more `class.*` cartridges (cleric, fighter/ranger, rogue, etc.). Each is a
     `Cartridge` in `src/library.ts` + chargen seeding in the preset. **Do the deferred MM fix
     here:** add a lane-picking line to `CLASS_MAGE.rules`, e.g. "ATTACK SPELLS IN COMBAT resolve
     like any other attack — an Arcana check vs the target's Defense (no spell 'always hits'); on a
     hit, damage uses the combat damage bands scaled by circle." See [[mm-adjudication-content-gap]].
   - **Regions** — more `region.*` cartridges beyond `dwarven_mines` (each = fiction + factions +
     stamping discipline; the mines is the template).
   - **Spells** — expand the spell vocabulary; decide per spell whether it needs a schema/mechanical
     home (like Light → the light economy) or stays adjudicated free fiction (the Elbereth /
     enumerate-only-what-touches-mechanics discipline — §13 caveat 3).
   - **Watch the scope rail:** the SYSTEM is broad, the CONTENT ships narrow. Author a couple of
     polished things that pay off, not a sprawling catalogue (the library's own authoring note).
2. **More assets** — extend the DawnLike sprite pack (gnome is the only civilized race still
   untagged; 35/65 species tagged; Items/Objects/portraits are catalogue-only, not matched yet).
   Pipeline + workflow in `tools/dawnlike/` — see [[dawnlike-tagging-workflow]] (human IDs tiles,
   AI does mechanics; AI vision misreads 16px art, so don't let it guess).
3. **Testing + polish** — live-play the combined build, fix what surfaces, tighten prose/tone, make
   sure a stranger gets it unaided (the "content polish so a stranger gets it" half of the v1 target
   line in Design §15).

## Queued engine tasks (small, discrete — do outside a playtest, not mid-session)

- **Script-owned condition expiry** — the applier should tick `condition.ticks` down by the
  `meta.turn` delta and auto-remove expired ones (`ticks:null` = until-cured), exactly like
  `applyLight`/`applyDeaths`. From a real bug (a Shield buff the model had to hand-expire across a
  37-turn rest). Open question to settle then: derive `player.defense` from active conditions (like
  `light`) or keep it model-written base+bonus. Own tests, test-first.

## Post-v1 (do NOT pull forward)

Depth layers / §16 narrative threads; programmed chargen SCREEN (depends on §13 spell lists);
stealth-vs-light-economy resolution (flag for the class-depth pass — a Rogue carrying a lit torch
can't sneak). All noted in [[roadmap-state]].
