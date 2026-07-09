# Provenance — vendored Tavern Helper

The audit trail the MVU finding earned. DungeonState builds directly on Tavern Helper's
variable API; this file records **which Tavern Helper we audited against**, so that when
TH updates under the running stack, "is the API still what we built on?" is a diff against
a recorded version instead of archaeology. (This retires with the extension port, which
versions its own adapters; it costs five minutes today.)

## Why this file exists

**Do NOT install or depend on MVU / MagVarUpdate** (`MagicalAstrogy/MagVarUpdate`). Its
shipped code carries base64-obfuscated jailbreak prompts (`src/prompts/*.txt`, wired in
via `src/function/update/invoke_extra_model.ts`). DungeonState **reimplements** MVU's good
design ideas (mutation syntax, paren-counting extractor, dual stat/display data) on top of
Tavern Helper directly — mining its parser design for reference is fine; importing or
running it is not. Recording exactly what we DID build on is the other half of that
discipline.

## Vendored copy

- **Package:** Tavern Helper (JS-Slash-Runner / 酒馆助手)
- **Upstream:** https://github.com/N0VI028/JS-Slash-Runner
- **Version audited:** **4.8.11** (`manifest.json` / `package.json`;
  `minimum_client_version` 1.12.13)
- **Acquired as:** release zip extraction (`JS-Slash-Runner-main.zip`), not a git clone —
  so there is no commit hash to record; the manifest version is the pin. The copy is
  gitignored (`JS-Slash-Runner-main/`): re-extractable, reference only, not our code.
- **Date audited:** 2026-07-09

## What was audited

The variable API DungeonState is built on, in
`JS-Slash-Runner-main/JS-Slash-Runner-main/src/function/variables.ts`:

- `getVariables`, `replaceVariables`, `updateVariablesWith`, `insertOrAssignVariables`,
  `insertVariables`, `deleteVariable`, `registerVariableSchema` — the persistence /
  path / merge primitives we build on rather than reimplement.
- The `VariableOption` union and the swipe-id-indexed **`message` scope** used for the
  rewind/branching snapshots (M5).
- `src/function/index.ts` — confirms what is exported to script scope.
- Global auto-imports relied on by the schema at runtime: `z` (Zod) and lodash `_`.

Checked: the API surface above exists and behaves as the build assumes, and the vendored
tree contains **no** obfuscated-prompt injection of the MVU kind in the code paths we call.

## Refresh procedure

When Tavern Helper updates under the current stack: re-extract, bump the **Version
audited** and **Date** above, re-confirm the API surface in the "What was audited" list,
and note any signature changes that touched the primitives DungeonState calls.
