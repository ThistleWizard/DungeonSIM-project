# DungeonState — Extension port: build spec (Phase 1, feature parity)

*Executes Phase 1 of `DungeonState-extension-assessment.md` (decisions resolved with the
owner 2026-07-05 — do not relitigate them here): DungeonState becomes a first-party
SillyTavern **UI extension**, installable from a GitHub URL, with Tavern Helper demoted to
dev tooling. Same `src/` core, a second bootstrap, a manifest, a new build target. Every
seam below was re-verified against the owner's live install (**ST 1.16.0**,
`C:\SillyTavern\SillyTavern`) on 2026-07-09; file:line references point there.*

**One-line scope:** split `bootstrap()` out of `runtime.ts` into `src/platform/`
(`tavern-helper.ts` byte-equivalent to today + new `st-extension.ts` built on
`SillyTavern.getContext()`), add `manifest.json` + `npm run build:extension` (bundled
libs, committed `dist/`), replace TH script buttons with wand-menu entries + a settings
drawer, guard against TH/extension double-apply, and hand over for the live-verify
matrix. Engine, renderers, schema, preset: untouched.

---

## 1. Verified seam inventory (ST 1.16.0)

The extension touches ST **only** through `globalThis.SillyTavern.getContext()`
(script.js:290) plus the documented DOM mount points. No relative imports into ST
modules — that keeps us off ST's internal file layout.

| Need | Native seam | Verified at |
|---|---|---|
| chat-scope store | `ctx.chatMetadata.variables` + `ctx.saveMetadataDebounced()` | st-context.js:128–129 |
| message-scope snapshots | `ctx.chat[mid].variables[swipe_id]` (TH's exact shape — existing chats keep snapshots) + debounced `ctx.saveChat()` | TH variables.ts:142–148; getContext `saveChat` = `saveChatConditional` |
| events | `ctx.eventSource.on/.makeFirst` + `ctx.eventTypes` — `message_received(id, type)` (script.js:3662, 6470…), `generation_started(type, opts, dryRun)` (script.js:4132), `message_swiped`, `message_deleted`, `chat_id_changed` | events.js; eventemitter.js:90 (`makeFirst`) |
| injection | `ctx.setExtensionPrompt(key, content, 1 /*IN_CHAT*/, depth, false, 0 /*SYSTEM*/)` | script.js:8695; types script.js:455 |
| footer embed | write `chat[mid].mes` (+ `swipes[swipe_id]` when present), `ctx.updateMessageBlock(mid, chat[mid])`, debounced save | script.js:1933; TH chat_message.ts:244–248 |
| slash commands / popups | `ctx.SlashCommandParser`, `ctx.SlashCommand`, `ctx.Popup` — **unchanged**, `commands.ts` already uses this surface | st-context.js:158 |
| buttons | none native → wand menu `#extensionsMenu` entries + settings drawer `#extensions_settings2` | extensions.js:560; index.html:5633/5651 |
| shells' DOM access | `parent.document` etc. — **works unchanged**: on a top-level page `window.parent === window` | display.ts:203, cabinet.ts:267, mobile.ts:257 |
| jQuery, toastr | page globals | — |
| loading | `<script type="module" src="/scripts/extensions/third-party/<name>/<manifest.js>">` | extensions.js:686–700 |

### Two semantics that CHANGE vs Tavern Helper — the port's real content

1. **`chat_metadata` is reassigned per chat** (script.js:848, 7435, …) while `chat` is a
   stable array mutated in place (script.js:7436 `splice`). Therefore: **never cache the
   context or anything off it** — every adapter closure calls
   `SillyTavern.getContext()` at use time. One cheap rule, kills the whole staleness
   class.
2. **The extension boots once per page; TH scripts re-booted per chat.** TH gave us a
   free re-init (fresh injection seed, fresh panels) on every chat switch. The ST
   platform must listen to `CHAT_CHANGED` (`chat_id_changed`) and call
   `runtime.refreshInjection()` — the injection, footer-less panels, shells, and the
   chargen gate (empty state ⇒ `[CURRENT STATE]` shows no character) all re-derive from
   the new chat's variables through the existing refresh bus. No other per-chat state
   exists by design (view state is driver-owned; sticky prefs are localStorage).

## 2. Code changes

### 2.1 Platform split (`src/platform/`)

- `src/platform/tavern-helper.ts` — today's `bootstrap()` + `TavernGlobals` moved
  verbatim from `runtime.ts` (plus the ButtonHost below). `runtime.ts` keeps
  `createRuntime` + the `RuntimeDeps`/`Runtime` types and stops self-executing —
  **the `bootstrap()` call at module bottom moves into each platform entry.**
- `src/platform/st-extension.ts` — builds the same `RuntimeDeps` from
  `SillyTavern.getContext()`:
  - store: read/write `getContext().chatMetadata.variables` (create `{}` when absent) +
    `saveMetadataDebounced()` after write;
  - timeline: `lastIndex = chat.length - 1`; snapshots at
    `chat[mid].variables[swipe_id ?? 0]` normalising `variables` to a swipe-indexed
    array exactly like TH (variables.ts:142–147) so pre-port chats read back;
    write triggers a lodash-debounced `ctx.saveChat()` (~1 s, bundled `_`);
  - `getMessageText` / `setMessageText`: `chat[mid].mes` (+ swipe copy) +
    `updateMessageBlock` + debounced save;
  - events: `eventSource.on`/`makeFirst` with `ctx.eventTypes` ids (same names the
    runtime already defaults to);
  - `injectPrompts` shim → `setExtensionPrompt` (position `'in_chat'`→1, role
    `'system'`→0);
  - `CHAT_CHANGED` → `refreshInjection()` (semantic #2);
  - then the same shell wiring `bootstrap()` does today (commands, display, cabinet,
    mobile, shared wish, dawnlike pack).
- `src/index.ts` — the extension entry: presence guard (below) + `bootstrapExtension()`.
  `build:script` keeps `src/platform/tavern-helper.ts` as its entry (which imports
  runtime and self-runs), so the TH bundle behaviour is byte-equivalent until retired.

### 2.2 ButtonHost (the one shell edit)

The shells' only TH-specific need is a named toggle button. New tiny seam, threaded like
`pack`/`wish`:

```ts
export interface ButtonHost {
  register(name: string, onClick: () => void): void;
}
```

- `bootstrapDisplay/Cabinet/Mobile` gain an optional `buttons?: ButtonHost` param; when
  absent they fall back to the TH globals they read today (existing spikes/tests
  unchanged). The display guard drops its hard requirement on `replaceScriptButtons`
  when a ButtonHost is supplied.
- TH platform host: first `register` uses `replaceScriptButtons`, subsequent
  `appendInexistentScriptButtons` — reproduces today's exact clobber-then-append
  behaviour.
- ST platform host: appends a `.list-group-item` entry to `#extensionsMenu` (the wand
  menu — the standard third-party pattern), idempotent per name.

### 2.3 Coexistence guard (assessment cons #3)

Both bootstraps check/set `globalThis.__DUNGEONSTATE_ACTIVE__`. The extension sets it
(loads first — extensions load at app init, TH scripts per chat); the TH bootstrap sees
it and refuses with one `console.info`. A stale TH paste can then never double-apply a
turn. The flag carries the `VERSION` string so the console shows *which* build owns the
chat.

### 2.4 Settings drawer + `/dungeon-debug`

- Drawer panel appended to `#extensions_settings2`: an inline-drawer (ST house style)
  with the three shell toggles (wired to the same toggle closures as the wand buttons /
  slash commands) and a version line. No new persistence — the shells already own their
  sticky keys.
- `/dungeon-debug`: dumps `readDungeon(store)` JSON to a popup (and console) — the
  replacement for TH's variable inspector when away from the dev machine. ~10 lines in
  `commands.ts` via the existing `registerView` machinery.

## 3. Packaging

- **`manifest.json`** (repo root): `display_name: "DungeonState"`, `js:
  "dist/index.js"`, `css: "dist/style.css"` (empty placeholder v1 — styles are injected
  JS-side today), `version`, `author`, `homePage`, `minimum_client_version: "1.16.0"`.
  ST installs by cloning the repo's **default branch** and fetching
  `/scripts/extensions/third-party/<repo>/manifest.json`.
- **`npm run build:extension`** (`tools/build-extension.mjs`, sibling of
  `build-script.mjs`): entry `src/index.ts`, esbuild ESM bundle → `dist/index.js`,
  **no globals plugin** — lodash/zod/yaml/json5 all bundled (served by the user's own
  ST; size is irrelevant). Same `__DUNGEONSTATE_VERSION__` stamp. `dist/` for these two
  artifacts becomes committed (un-ignore just `dist/index.js` + `dist/style.css`).
- **Release flow** (assessment decision 3): a `release` branch set as the repo's GitHub
  default — carries `manifest.json` + freshly built committed `dist/`. Shipping = merge
  `main` → `release` + rebuild + commit dist. `RELEASING.md` gains the extension steps;
  the owner's phone install can be switched onto a dev branch once (`git checkout` in
  the installed folder) after which ST's **Update** button pulls that branch.
  *Note: `manifest.json` + committed `dist/` land on `main` too — a `main` install must
  work for the dev loop; `release` just lags at the last shipped state.*

## 4. Tests (all pure-side, Vitest)

- `tests/platform-st.test.ts` — drive `st-extension.ts`'s adapter factories with a fake
  `SillyTavern.getContext()`: store read/write hits `chatMetadata.variables` + calls
  `saveMetadataDebounced`; **context re-read per access** (swap the fake's
  `chatMetadata` object between calls — the write must land in the new one); timeline
  normalises legacy object-shaped `variables`, indexes by `swipe_id`, `lastIndex`
  tracks `chat.length`; footer write updates `mes` + `swipes[swipe_id]` + calls
  `updateMessageBlock`; injection shim maps position/role constants; `CHAT_CHANGED`
  re-seeds injection (spy on `setExtensionPrompt` count).
- Coexistence: fake both environments, assert the second bootstrap refuses.
- ButtonHost: TH host replace-then-append order; shells register via an injected fake
  host (no TH globals present) and still mount.
- Regression: full existing suite green — `createRuntime` untouched, shells behave
  identically when `buttons` is absent.

## 5. Exit criteria (→ `HANDOVER-extension-port-livetest.md`)

Install from the GitHub URL on desktop **and** phone, TH script disabled, then: chargen
seeds; a normal turn applies + footer embeds + `[CURRENT STATE]` injects (prompt
inspector); the M5 rewind suite (swipe fwd/back, regenerate no-double-apply,
delete-then-rerun); an **existing pre-port chat** opens with state + snapshots intact;
chat switch A→B→A shows the right state each time (semantic #2); all three shells +
`/map /character /inventory /display /cabinet /mobile /dungeon-debug`; wand-menu
entries + settings drawer; TH re-enabled with the old script pasted → refuses (guard).
Retire the TH build target + LOADING.md paste flow in the same PR that closes the
matrix (assessment decision 1 pulls Phase 3's retirement forward).

## 6. Non-goals (Phase 2+, spec'd in the assessment)

Prompt-fragment modularisation / mapper-only mode; module manifest + applier pass
registration; JSON content-pack loading; any preset change; any engine change.
