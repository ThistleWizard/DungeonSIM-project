# Releasing DungeonState

How to cut a release a second person could install without cloning or building. Since
the extension port (DungeonState-extension-port-spec.md), the primary install is
**Extensions → Install extension → paste the GitHub URL** — ST clones the repo's
default branch and loads `manifest.json` → `dist/index.js`. Two artifacts ship: the
committed extension bundle and the Phase-2 preset (`DungeonSIM-Phase2.json`). No
gameplay, schema, or preset semantics are decided here — this is packaging only.

## The `dist/` question (resolved — do not relitigate)

The extension port assessment (`DungeonState-extension-assessment.md`, resolved
decision #3) settled how the built bundle reaches users: **a `release` branch is the
repo's default branch** — what ST's installer clones — carrying `manifest.json` + the
committed `dist/index.js`; development stays on `main` / feature branches. Shipping is
merge `main → release` + rebuild + commit `dist/index.js`. `dist/index.js` is also
committed on `main` (un-gitignored specifically) so a dev-branch install works — the
owner's phone/test install is a git clone and can be switched to any branch once
(`git checkout <branch>` inside the installed folder), after which ST's **Update**
button pulls that branch.

The Tavern Helper script bundle (`dist/dungeonstate.js`, `npm run build:script`) stays
gitignored: it is attached to GitHub releases only, and retires entirely once the
extension is live-verified (assessment decision #1).

## Checklist

1. **Green CI.** The `ci` workflow (typecheck + full vitest suite) is green on the commit
   you are releasing. Do not release a red tree.
2. **Build the extension.** `npm run build:extension` → `dist/index.js`, and **commit
   it** (the ST installer has no build step). Sanity-check the console banner version
   stamp matches the release commit.
3. **Regenerate the preset.** `python tools/build-phase2-preset.py` →
   `DungeonSIM-Phase2.json`. The generator asserts its anchors and that no Phase-1
   emission text survives; never hand-edit the preset.
4. **Merge `main → release`** (the repo's default branch) with the freshly built
   committed `dist/index.js`. This is the step that actually ships to installers.
5. **Tag.** `git tag vX.Y.Z` on the release commit; push the tag.
6. **GitHub release.** Create the release for the tag with the preset attached
   (`DungeonSIM-Phase2.json`; plus `dist/dungeonstate.js` while the TH target still
   exists) and a change list written in the project's delta-log voice (what changed,
   blocked/desync-style precision — see the module map in `CLAUDE.md`).
7. **Verify provenance is current.** If the vendored Tavern Helper was re-extracted or
   its variable API re-audited since the last release, update `PROVENANCE.md`.

## Done when

`vX.Y.Z` exists on GitHub, and a second person can install DungeonState by pasting the
repo URL into ST's extension installer + importing the preset from the release page —
no cloning, no building. The current target is **v0.2.0** (the Phase-2 preset version).
