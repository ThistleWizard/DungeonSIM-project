# DawnLike pack — handover (2026-06-26)

State at the end of the tagging/wiring session. Next session is **live-testing in SillyTavern
and fixing whatever looks wrong** — clear context first, then start here.

## TL;DR

The DawnLike sprite pack is **built, hand-tagged, and wired into the runtime**, but **NOT yet
verified in the running app.** Branch `dawnlike-pack` (5 commits, not PR'd/merged to `main`).

- Pack: `src/packs/dawnlike.ts` (`dawnlikeCharacterPack`, **122 sprites**), 13/13 archetypes, 35/65
  species tagged.
- Runtime flipped: `src/runtime.ts` `bootstrap()` resolves against `dawnlikeCharacterPack`.
- Deliverable rebuilt: `dist/dungeonstate.js` (227 KB). 172 tests pass, typecheck clean.

## What changed this session

1. **Species (subtype) tier in the resolver** — the real fix. Before: `archetype ×10 ≫ descriptor
   ×1`, so a goblin emitting `humanoid,fanged` could resolve to a `fanged` orc (same archetype,
   shared descriptor). Now: **archetype ×10 ≫ species ×5 ≫ descriptor ×1** (`src/sprites.ts`
   `scoreSprite`). `src/pack.ts` has the `SUBTYPES` vocab (65 species). An unlisted species scores 0
   → falls back to archetype matching (graceful; preset list and pack needn't be in lockstep).
   Preset rule 5 (`tools/build-phase2-preset.py` → `DungeonSIM-Phase2.json`) now teaches
   `archetype → species → size → traits` and lists the species vocab.
2. **Full hand-review of every archetype's tags** — auto-tagging from the contact sheets had many
   misreads (AI vision is bad at 16px pixel art); the human re-IDed everything. See git log on
   `dawnlike-pack`.
3. **Coverage filled** — all 13 archetypes now have tiles (construct was empty; filled from
   Elemental0 golems). Faction roster: human, elf, dwarf, halfling, goblin, hobgoblin, orc, kobold,
   ogre, gnoll, lizardfolk.
4. **Runtime flipped** to the DawnLike pack + `dist/dungeonstate.js` rebuilt.

## To live-test (the whole point of next session)

1. Load `dist/dungeonstate.js` into SillyTavern (see `LOADING.md`).
2. **Activate the `DungeonSIM-Phase2.json` preset** — it's the one whose rule 5 tells the model to
   emit `tags:['<archetype>','<species>',...]`. Without it you only get archetype-level matches.
3. Play and watch the display panel's scene window:
   - Mobs render as DawnLike pixel sprites (not the SVG silhouettes).
   - Species pins identity: goblin→goblin, orc→orc, dwarf→dwarf.
   - Same-type mobs vary per-instance and stay stable across turns/swipes.
   - Untagged species fall back to archetype art; unknown things show the text placeholder.

## Likely bug surface (where to look when something's wrong)

- **Wrong art in combat** → the tile is mistagged. Open `tools/dawnlike/review.html` (rebuilt by
  `npm run build:dawnlike`), find the sprite, fix its `[col,row]`/species in `picks.mjs`, rebuild.
- **A creature shows a placeholder / generic art** → its species isn't tagged in the pack, OR the
  model didn't emit the species tag (check the preset is active and rule 5 is current).
- **Model emits a species we don't have** → harmless (archetype fallback), but if it's common,
  tag a tile for it. The build prints `species tagged: N/65`.
- **Sprite doesn't update on swipe/rewind** → that's the M7 lock/refresh path in `runtime.ts`
  (`resolveSprites` runs before snapshot/footer/injection), not a pack issue.

## The tagging loop (how to make changes)

The human IDs tiles, the AI does mechanics — see the [dawnlike-tagging-workflow] memory. Edit
`tools/dawnlike/picks.mjs`, then:

```
npm run build:dawnlike      # slices + validates + writes pack + review.html (off-vocab/bad coord FAILS)
npm run dawnlike:contact     # regenerate the labelled, self-contained contact/index.html for picking
npm test                     # tests/dawnlike.test.ts + tests/sprites.test.ts
npm run build:script         # rebuild dist/dungeonstate.js after any pack change to load in ST
```

`review.html` (gitignored) = every picked sprite at 96px + its resolver tags + coverage strip.
`contact/index.html` = every tile labelled `col,row` (data-URIs inlined → openable when sent).

## Open items (all optional, none blocking)

- `tools/dawnlike/REVISIT.md` — Undead0 `[0,3]` unreadable, needs a substitute (construct gap is
  resolved).
- `gnome` — last civilized race untagged (Humanoid0/Player0 likely have candidates).
- `huge` size unused — bump a dragon/kraken/golem if you want a `size:'huge'` exact match.
- Items/Objects/portraits are catalogue-only in the manifest (not matched to the resolver yet).

## Viewport — future enhancements (noted from first live play, 2026-06-27)

The graphical system WORKS live (sprite populated on attack; then relaxed so a present-but-unaware
mob also shows — `src/display.ts` `renderViewport`, `present` vs `inCombat`). Longer-term wants:
- **Larger sprites** — current viewport art is small; scale it up (16px source, so upscale the
  `<img>` in `fillSprites` / the slot CSS; watch pixelation stays crisp via `image-rendering`).
- **Backgrounds + objects in view regardless of combat** — the scene window should render the room
  (typed background already exists via `sceneTint`) plus visible objects/features, not just a faced
  mob. Bigger scene-composition job; the viewport is currently mob-or-nothing over a tint.

## Don't re-derive

- Coordinates in `picks.mjs` are human-verified — don't "correct" them from a fresh AI read.
- The pack art is CC-BY-SA (see `CREDITS.md`). The Platino easter-egg tile in Reptile0 is avoided.
- Don't import/run MVU (see root `CLAUDE.md`); the species tier is our own, on Tavern Helper.
