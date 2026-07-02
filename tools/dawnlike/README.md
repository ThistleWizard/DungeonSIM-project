# DawnLike sprite pipeline

Turns the vendored **DawnLike** tileset (16×16 sheets under `Sprites/Dawnhack Sprites/dawnlike-master/`,
gitignored) into the M7 sprite pack — a generated `SpritePack` the runtime drops in with no engine
change. You **slice + tag by hand** in one config; the build does the rest.

```
contact sheets ──▶ you pick + tag in picks.mjs ──▶ build ──▶ manifest.json + dawnlike.ts
```

No API key, no model. The automation is the slicing, the searchable manifest, and the build.

## Files

| File | What it is |
|---|---|
| `contact.mjs` | Generates contact sheets (`contact/index.html`) so picking tile coordinates is fast. |
| `picks.mjs` | **The one file you edit** — your chosen tiles + their tags. |
| `build-pack.mjs` | Slices the picked tiles, validates tags, writes the manifest + pack module. |
| `lib.mjs` | Shared helpers (PNG crop/upscale, vocab loader). Don't need to touch. |
| `contact/` | Generated contact sheets (gitignored). |

Outputs (committed): `src/packs/dawnlike.manifest.json` (the searchable schema) and
`src/packs/dawnlike.ts` (the generated pack).

## The tag set

These are the **only** valid values — they come from `src/pack.ts`, and the build **fails** on
anything else (so typos can't ship).

- **Archetype** — set **once per sheet** (the highest-weight match tag, ×10):
  `humanoid · beast · undead · construct · ooze · dragon · insectoid · demon · elemental · plant · vermin · aberration · fey`
- **Species (subtype)** — per tile, optional, the IDENTITY within an archetype (×5, above
  descriptors): `goblin · orc · kobold · ogre · skeleton · wraith · wolf · drake · spider …` — the
  full list is `SUBTYPES` in `src/pack.ts`. Goes in the tile's `tags` array, **first** (after the
  archetype is implied by the block). This is what makes a goblin resolve to a goblin and not a
  `fanged` orc. Partial coverage is fine — an untagged species falls back to archetype matching.
- **Size** — per tile: `tiny · small · medium · large · huge`
- **Descriptors** — per tile, 0–3, the VARIANT within a species (×1): `armored · winged · horned ·
  robed · skeletal · fanged · tentacled · fiery · icy · spectral · aquatic · clawed · scaled · furred · multi_eyed`

## Step by step

1. **Generate contact sheets** (defaults to Characters):
   ```
   npm run dawnlike:contact            # or: node tools/dawnlike/contact.mjs Items Objects Commissions
   ```
   Open `tools/dawnlike/contact/index.html` in a browser. Every tile is labelled `col,row`.

2. **Edit `picks.mjs`.** Find (or add) the block for a sheet. Set its `category` and — for
   characters — its `archetype` (one of the list above). **Do not repeat archetype per tile**;
   the build prepends it automatically as the first tag.

3. **Add a line per tile you want:**
   ```js
   { col: 3, row: 2, tags: ['skeleton', 'armored'], size: 'medium', name: 'skeleton warrior' }
   ```
   - `tags` — the **species** first (if the creature has one — `goblin`, `skeleton`, `wolf`…),
     then any **descriptors** that clearly apply. Species pins identity; descriptors pick the
     variant. None of either? `tags: []`.
   - `size` — your read of scale (most humanoids `medium`, rats `small`, dragons `large`/`huge`).
   - `name` — free text, for the searchable manifest only (not used for matching).

4. **Pick ≥2 tiles per archetype** so same-type mobs get visual variety (the resolver ties-break
   by mob id). Add descriptor-tagged variants where the sheet supports it (skeletal from Undead0,
   armored/robed from Humanoid0, winged/scaled from Reptile0).

5. **Build:**
   ```
   npm run build:dawnlike
   ```
   Off-vocab tag/size or a bad coordinate **fails** the build with the offending entry. Thin
   archetype coverage and blank tiles just **warn** (so you can author incrementally).

6. **Review** the build outputs:
   - **`tools/dawnlike/review.html`** — open in a browser: every sprite at 4× next to its
     resolver tags (`archetype · descriptors · size`) and source `[col,row]`, grouped by
     archetype, with a coverage strip up top (zero-sprite vocab values flagged red). This is the
     fastest way to verify a tag matches its art — if a sprite looks wrong, the `[col,row]` tells
     you exactly what to fix in `picks.mjs`.
   - `src/packs/dawnlike.manifest.json` — plain JSON (grep/jq it). The build also prints a
     one-line coverage report (archetypes/descriptors/sizes with no sprite).

   Tweak `picks.mjs`, rebuild. Run `npm test` — `tests/dawnlike.test.ts` checks the pack stays
   well-formed.

## How matching works (so you don't over-tag)

Three weighted tiers, coarse→fine: **archetype ×10 ≫ species ×5 ≫ descriptor ×1** (size scores as
a descriptor). Archetype carries the body plan; **species** pins identity (a `goblin`-tagged mob
beats an `orc` even when they share `fanged`); descriptors only nudge **within** a species (an
`armored` orc beats a plain one). The species weight is set above any realistic pile of shared
descriptors, so you don't need to over-tag — a clean archetype + species + one good descriptor is
plenty. Unknown tags simply don't match — they never break anything, which is why a species the
pack hasn't covered yet just falls back to archetype matching.

## Going live

The runtime still ships the built-in SVG silhouettes (`DEFAULT_PACK`). Once Characters coverage is
reasonably complete (ideally all 13 archetypes — the build warns about gaps), flip the pack in
`src/runtime.ts`: replace the two `DEFAULT_PACK` references in `bootstrap()`
(the `createRuntime({ pack: ... })` arg and the `bootstrapDisplay(store, ..., warn)` arg) with
`dawnlikeCharacterPack` (imported from `./packs/dawnlike.js`), then `npm run build:script`.

## Items / Objects / Portraits

Run `dawnlike:contact Items Objects Commissions` and add blocks with `category: 'item' | 'object'
| 'portrait'` and a `kind` label (no archetype). They land in the manifest as a tagged catalogue
for future inventory/portrait work — **not** wired to the mob resolver yet.

## Deferred: LLM auto-tagging

If we ever auto-curate the *bulk* library (keep every non-blank tile, hundreds of them), a Haiku
vision pass becomes worth it. Spec lives in `DungeonState-dawnlike-pack-spec.md` and the plan;
not built — at this scale hand-tagging in `picks.mjs` is faster and more accurate.

## License

DawnLike is **CC-BY-SA 3.0**. The generated `dawnlike.ts` and `dawnlike-*.ts` carry the art and so
inherit CC-BY-SA 3.0. See `CREDITS.md` at the repo root.
