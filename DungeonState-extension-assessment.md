# DungeonState → native SillyTavern extension: assessment & refactor plan

*Assessed 2026-07-05 against branch `occupants` (229e0ea). Question: can the
preset + card + Tavern-Helper-script stack become a first-party ST **UI extension**
("preset + extension"), and can the build split into engine/content modules with
user-facing toggles (MUD-Mapper-only mode, third-party content packs, other genres)?*

**Verdict: yes, and it is much cheaper than it looks.** The injected-deps discipline
already did the hard part: the pure core (schema, parser, applier, store, rewind, every
renderer — all 284 tests) has **zero** Tavern Helper coupling. TH touches live only in
the bootstrap adapters at the bottom of `runtime.ts` / `commands.ts` / the three shell
files. The refactor is: write a second bootstrap against ST's native extension API,
add a `manifest.json`, change the build target. The modularity goal is a second,
mostly-independent phase — and its one real architectural move (prompt fragments owned
by the extension instead of baked into the preset) fixes an existing failure mode
(preset/script grammar version skew) for free.

---

## 1. The decisive finding: storage is already native

Tavern Helper does not have its own store. Verified in the vendored source
(`src/function/variables.ts`):

- **chat scope** = ST's own `chat_metadata.variables` (line 73/152)
- **message scope** = `chat[message_id].variables[swipe_id]` on ST's own message
  objects (line 70/147) — saved with the chat by ST itself
- **events** = TH forwards ST's `eventSource` / `event_types` verbatim
  (`use_event_source_on.ts`; `chat_message.ts` emits `event_types.MESSAGE_RECEIVED`)
- **injection** = `injectPrompts` wraps ST's `setExtensionPrompt`

Consequences:

1. **Migration is free.** A native extension reads/writes the same locations. Every
   existing playtest chat keeps its state, snapshots, and rewind history unchanged.
2. **The rewind design ports intact.** Swipe-indexed snapshots live on ST message
   objects already; the `Timeline` adapter changes ~10 lines.
3. **Event semantics are already proven.** We live-verified `GENERATION_STARTED`
   reporting `'swipe'|'regenerate'` etc. — those were ST's events all along, one
   wrapper removed.

## 2. Port surface (complete inventory)

Every TH/iframe API the code touches, and its native replacement:

| Current (TH) | Where | Native ST replacement | Cost |
|---|---|---|---|
| `getVariables`/`replaceVariables` (chat) | `bootstrap()` store adapter | `chat_metadata.variables` via `getContext().chatMetadata` + `saveMetadataDebounced()` | trivial (same storage) |
| message-scope snapshot read/write | `Timeline` adapter | `chat[mid].variables[swipe_id]` + `saveChatDebounced()` | trivial (same storage) |
| `eventOn`/`eventMakeFirst`, `tavern_events` | `bootstrap()` | `eventSource.on`/`eventSource.makeFirst`, `event_types.*` | trivial (TH forwards these) |
| `injectPrompts` | `refreshInjection` | `setExtensionPrompt(key, content, IN_CHAT, depth, scan, role)` | trivial (TH wraps this) |
| `getChatMessages`/`getLastMessageId` | apply path | `getContext().chat[mid].mes` / `chat.length - 1` | trivial |
| `setChatMessages` (footer embed) | apply path | write `chat[mid].mes` (+ `swipes[swipe_id]`), re-render via `updateMessageBlock`, `saveChatDebounced()` | **the one careful port** — verify re-render + swipe copy across an ST update |
| `replaceScriptButtons`/`appendInexistentScriptButtons`/`eventOnButton` | Display/Cabinet/Mobile toggles | none — TH-only concept. Replace with extension-owned UI: settings drawer + wand-menu entries (slash commands `/display` `/cabinet` `/mobile` already exist) | small UI rework; the only user-visible change |
| `parent.document` (iframe → ST DOM) | display/cabinet/mobile mounts | just `document` — extension runs in-page | trivial (a simplification; kills a whole class of iframe quirks) |
| `_`, `z`, `YAML` iframe globals | `build-script.mjs` globals plugin | bundle them (drop the plugin; json5 already bundles) | trivial; bigger bundle, locally served |
| `SillyTavern.getContext()` slash-command APIs | `commands.ts` | unchanged — already native | none |
| `toastr` | warn toasts | global on the ST page | none |

Not in the table because it never touched TH: the entire `src/` core, the preset, the
character card, and the Cabinet's `#sheld` reparenting (that was always raw ST DOM —
we are already coupled to ST internals *harder* than anything this port adds).

## 3. Packaging & the two stated problems

A ST UI extension is a git repo with a root `manifest.json` (`display_name`, `js`,
`css`, `version`, …) pointing at a committed bundle. Users install it from
**Extensions → Install extension → paste GitHub URL** — including from a phone browser.
Extensions are stored per-user server-side, so every client of that user gets it.

- **Problem 1 (mobile testing):** solved. Dev loop becomes push → tap **Update** in
  ST's extension manager on the phone. No desktop session, no script pasting.
- **Problem 2 (distribution):** solved. One URL + one preset import, versus
  "install a large third-party Chinese extension, open its script library, paste a
  200 KB bundle, enable it." The TH dependency was the adoption killer; this removes it.

Requirement this adds: the built `dist/index.js` must be **committed** (ST installs
from git, no build step). A `build:extension` script + a release checklist line handles it.

## 4. Pros / cons

**Pros**
1. Installable by normal humans; shareable as a link. (The whole point.)
2. Phone-only dev/test loop — push, tap Update, play.
3. Drops the third-party-extension trust ask entirely; we vet zero upstream script code.
4. First-class UI surface: a real settings drawer (the module toggles live here),
   own buttons, own CSS injection — no per-script-button workarounds.
5. Zero-cost migration: same storage; existing chats just work.
6. One less translation layer over ST's events/injection — fewer semantics to re-verify
   per TH release; we pin to ST's stable extension-facing API instead.
7. In-page execution simplifies the shells (no `parent.document`, no iframe lifetime).

**Cons / risks**
1. We own ST-version compatibility directly. *Mitigation: the surface is ST's stable
   extension API (eventSource, setExtensionPrompt, chat_metadata, slash commands);
   TH had the same exposure plus its own; the Cabinet already pinned us to ST internals.*
2. The footer-embed port (`setChatMessages` → manual write + re-render) is the one
   genuinely version-sensitive seam. *Mitigation: it's optional by design — absent dep
   ⇒ no footer, state still applies. Live-verify it specifically.*
3. Running the TH script AND the extension simultaneously would double-apply turns.
   *Mitigation: a `globalThis` presence flag — extension sets it, TH bootstrap refuses
   with a console note; plus uninstall instructions.*
4. Dual-target maintenance while both builds exist. *Mitigation: same `src/`, two
   bootstrap files; retire the TH target after the extension live-verifies.*
5. We lose TH's variables panel for debugging. *Mitigation: keep TH on the dev machine
   only; add a `/dungeon-debug` dump command (10 lines over the existing store).*
6. Bundle grows by lodash+zod+yaml. Irrelevant: served locally by the user's own ST.

**Effort estimate** (using the project's session-scale): adapter + manifest + build
target ≈ 1–2 sessions; buttons/settings drawer ≈ 1; the live-verify matrix (M5 rewind
suite, footer, chargen, all three shells, desktop + phone) ≈ 1–2. The live-verify is
the long pole — raw event timing (does `MESSAGE_RECEIVED` fire before or after the
message is committed/saved; when is `swipe_id` current) must be re-proven without TH
in the middle, exactly like the M5 verification round.

## 5. Engine/content modularity (the second ask)

Current layering is already ~80 % of the way there:

- **Engine (pure):** schema / parser / applier / store / rewind — no UI, no prompts.
- **Presentation (pure renderers + guarded bootstraps):** map, sheet, footer,
  occupants, display, cabinet, mobile.
- **Content (data-only):** `pack.ts` sprite packs, `library.ts` cartridges — swap the
  module, ship a different game. The §13 cartridge system is *literally* the mod
  format the goal describes (a horror pack or JRPG party pack = a cartridge library +
  sprite pack + region/class content).

What's missing for "toggle just the mapper" and true content packs:

1. **Prompt modularization — the one real architectural move.** Today the mutation
   grammar, room rules, combat rules etc. are baked into the monolithic DungeonSIM
   preset; the extension can't offer "mapper only" because the *prompt* is
   all-or-nothing. The move: each module contributes a **prompt fragment** (the
   grammar/rules it teaches the model), and the extension injects enabled fragments
   alongside `[CURRENT STATE]` (same `setExtensionPrompt` path, same refresh).
   - MUD-Mapper-only mode then = core-state + mapper fragments injected over *any*
     preset/card the user already roleplays with. The map, `/map`, and the mobile
     drawer come along; combat/character/cartridges stay dark.
   - Bonus that pays for the surgery: **the mutation grammar and the parser finally
     version together.** Today a preset/script mismatch is a real, documented failure
     mode (LOADING.md troubleshooting: "everything `[BLOCKED]`"). Extension-owned
     protocol text eliminates it. The DungeonSIM preset keeps narration voice, CoT
     shape, and sampler settings — flavor, not protocol.
2. **Module manifest over the engine.** Formalize what already exists de facto: a
   module = { state subtree it owns (`rooms.*` / `player.*` / `combat.*` /
   `occupants`), applier guards + post-passes it registers (deaths, flights, light,
   skill-ranks become registrations instead of a hardcoded pass list), prompt
   fragment, renderers, settings toggles }. Moderate, fully unit-testable applier
   refactor; no behavior change with all modules on.
3. **Content-pack loading** — already spec'd as deferred (§15 JSON-manifest
   libraries): sprite packs + cartridge libraries as JSON fetched from a URL/folder,
   listed and enabled in the settings drawer. This is the third-party modding door.

**Scope warning:** don't over-atomize v1. The dependency graph is real (combat needs
character; occupants needs rooms; cartridges need whatever they rule over). Ship
**two grains** first — "Full DungeonSIM" vs "Mapper only", plus the shell toggles
that already exist — and split further only when someone actually wants a grain in
between. Every toggle combination is a test matrix row; the §16 discipline applies to
architecture too.

## 6. Phased plan

**Phase 1 — extension shell, feature-parity port.** New `platform/` bootstraps
(`st-extension.ts` beside the existing TH one; `runtime.ts`'s `bootstrap()` moves out
of the core file), `manifest.json`, `build:extension` target (bundle libs, commit
dist), settings drawer with the existing shell toggles, wand-menu/buttons replacing
TH script buttons, TH-coexistence guard. Preset workflow unchanged. Exit: the full
live-verify matrix passes on desktop + phone from a git-URL install.

**Phase 2 — modularity v1.** Prompt-fragment registry; extract the mutation-protocol
+ room-grammar text from `tools/build-phase2-preset.py` into extension-owned
fragments (the preset builder then *removes* them from the preset — generated, so
this is a script change, not preset hand-surgery); "Mapper only" mode; module
manifest + applier pass registration. Exit: mapper-only live-verified over a vanilla
RP card; full-game mode byte-identical in behavior to Phase 1.

**Phase 3 — content packs & retirement.** JSON-manifest loading for sprite packs +
cartridge libraries; settings UI lists/enables them; modder docs; retire the TH build
target and LOADING.md's paste flow. Exit: a demo third-party pack (the horror or JRPG
sketch) loads without touching `src/`.

Sequencing vs the current roadmap (occupants → condition-expiry → goals →
fast-travel → chargen): Phase 1 is independent of all of it and *multiplies the
value of every later live-verify* (phone loop). Reasonable slot: after the occupants
phone live-verify clears, before or alongside condition-expiry. Phases 2–3 can trail.

## 7. Decisions (resolved with the owner, 2026-07-05)

1. **Transition:** Tavern Helper stays installed on the owner's own machine/server as
   **dev tooling** (the prompt inspector and variable inspector are actively used),
   but is removed as a **runtime dependency** — the extension must run without it.
   Because storage is shared (§1), TH's variable inspector keeps working against the
   extension's state even after the TH *script* build is retired: the inspectors are
   a permanent dev convenience, not a coupling. The TH build target itself is retired
   once the extension live-verifies (pull Phase 3's retirement forward into the end
   of Phase 1); the coexistence guard (cons #3) still ships so the transition chat
   sessions can't double-apply.
2. **Prompt split:** hybrid, as recommended — protocol + per-module grammar move into
   extension-owned fragments (versioned with the parser); narration voice / CoT /
   samplers stay in the shipped preset. Confirmed precisely because the alternative
   forecloses mapper-only mode and keeps the version-skew failure mode alive.
3. **Repo shape:** one repo, two branches — a **release branch as the repo's default
   branch** (what "Install extension" clones; carries `manifest.json` + the committed
   `dist/` bundle) and ongoing development on `main`/feature branches as today.
   Mechanics: ST's installer clones the repo's *default* branch, and the installed
   extension folder **is a git clone** — so the owner's phone/test install can be
   switched to a dev branch once (`git checkout dev` inside the installed folder,
   or ST's branch switcher where available), after which the extension manager's
   **Update** button pulls *that* branch. Players who install the URL only ever see
   the default (release) branch. Shipping = merge `main` → release branch with a
   freshly built `dist/`. No second repo, no push ceremony.
4. **Identity:** **one extension, one project.** MUD-Mapper is a *mode* (the
   mapper-only toggle of Phase 2), not a separate extension — the owner is one
   hobbyist and will not maintain parallel open-source projects. The aim is a single
   clean release put into the world to see if it's useful; the mapper-only mode is
   how non-dungeon roleplayers sample it without adopting the whole game.
