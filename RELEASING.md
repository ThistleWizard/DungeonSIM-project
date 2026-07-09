# Releasing DungeonState

How to cut a release a second person could install from the GitHub release page alone.
Two artifacts ship: the bundled script (`dist/dungeonstate.js`) and the Phase-2 preset
(`DungeonSIM-Phase2.json`). No gameplay, schema, or preset semantics are decided here —
this is packaging only.

## The `dist/` question (resolved — do not relitigate)

`dist/` is gitignored on `main`. The extension port assessment
(`DungeonState-extension-assessment.md`, resolved decision #3) settled how the built
bundle reaches users: **a release branch is the repo's default branch**, carrying the
committed `dist/` bundle (and, post-port, `manifest.json`); development stays on
`main` / feature branches. Shipping is `main → release branch` with a freshly built
`dist/`. Until the extension port lands, the same shape holds for the plain script: the
committed `dist/dungeonstate.js` lives on the release branch and is attached to the
GitHub release, so `main` stays free of build artifacts.

> If you are releasing before the release branch exists, attach the two artifacts to the
> GitHub release directly (below) — that alone satisfies "install from the release page."
> Committing `dist/` is what the *extension* installer needs, not the release download.

## Checklist

1. **Green CI.** The `ci` workflow (typecheck + full vitest suite) is green on the commit
   you are releasing. Do not release a red tree.
2. **Build the script.** `npm run build:script` → `dist/dungeonstate.js` (the single
   loadable file). Sanity-check it bundled at all (non-empty, no esbuild errors).
3. **Regenerate the preset.** `python tools/build-phase2-preset.py` →
   `DungeonSIM-Phase2.json`. The generator asserts its anchors and that no Phase-1
   emission text survives; never hand-edit the preset.
4. **Land `dist/` on the release branch** (per the resolved decision above): merge
   `main → release` and commit the freshly built `dist/dungeonstate.js` there. Skip this
   step if you are only cutting a plain GitHub release with attached artifacts.
5. **Tag.** `git tag vX.Y.Z` on the release commit; push the tag.
6. **GitHub release.** Create the release for the tag with **both** artifacts attached
   (`dist/dungeonstate.js` + `DungeonSIM-Phase2.json`) and a change list written in the
   project's delta-log voice (what changed, blocked/desync-style precision — see the
   module map in `CLAUDE.md` for the vocabulary).
7. **Verify provenance is current.** If the vendored Tavern Helper was re-extracted or
   its variable API re-audited since the last release, update `PROVENANCE.md`.

## Done when

`vX.Y.Z` exists on GitHub with both artifacts attached, and a second person can install
DungeonState from the release page alone (script + preset) without cloning or building.
The current target is **v0.2.0** (the Phase-2 preset version).
