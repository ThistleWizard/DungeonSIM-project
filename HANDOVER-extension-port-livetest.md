# HANDOVER — extension port live-verify (branch `extension-port`)

*Phase 1 of the extension port is BUILT and unit-tested (315 tests + typecheck green;
spec: `DungeonState-extension-port-spec.md`). DungeonState is now installable as a
native SillyTavern extension — no Tavern Helper at runtime. Storage is byte-compatible
with the TH-era builds, so your existing playtest chats should just work. This doc is
the live-verify matrix that gates the merge to `main` (and the TH build's retirement).*

**The two version-sensitive seams to watch** (everything else is the same pure core):
the footer embed (now a direct `chat[mid].mes` write + `updateMessageBlock` re-render)
and the once-per-page boot (chat switches now re-seed via `CHAT_CHANGED` instead of
TH's per-chat script re-boot).

---

## 0. Setup — read this first

1. **Disable the DungeonState script in Tavern Helper BEFORE installing.** Your
   currently-pasted script predates the coexistence guard — if both run, every turn
   applies TWICE. (Tavern Helper itself can stay installed: its prompt/variable
   inspectors keep working against the extension's state — that's the "dev tooling"
   decision.)
2. Keep a junk copy of a real playtest chat for poke 5 (state restore is designed-in,
   but test on a copy first anyway).

## 1. Install from git URL (desktop)

Extensions (stacked-cubes icon) → **Install extension** → URL
`https://github.com/ThistleWizard/DungeonSIM-project` → in the **branch** field type
`extension-port` → Install just for me. Reload the page.

- **PASS:** console shows `[DungeonState] v0.1.0 extension-port@… — native extension
  initialised …` and the extension appears in Manage extensions.
- The extension manager's **Switch branch** button (admin) can move the install
  between branches later; **Update** then pulls that branch — this is the new dev loop.

## 2. Fresh chat — chargen

New chat with the DungeonSIM character + `DungeonSIM-Phase2.json` preset, exactly as
before.

- **PASS:** chargen gate fires (model runs character creation), the seed mutations
  apply, `/character` and `/dungeon-debug` show the seeded sheet/tree. TH's prompt
  inspector should show the injected block keyed `DUNGEONSTATE_dungeon_state`
  (in-chat, depth 1, system).

## 3. Normal turn loop

Play a few turns, including one combat turn.

- **PASS:** mutations apply (footer values change), the MUD footer appears in the AI
  message BEFORE the `<UpdateDungeon>` block, no `[BLOCKED]`/`[DESYNC]` toasts beyond
  the usual, `/map` renders, and the injected `[CURRENT STATE]` tracks each turn.

## 4. M5 rewind suite (the classic four)

a) swipe to a new roll → different outcome applies from the PRE-turn baseline (no
double-apply); b) swipe BACK → old swipe's state restores; c) regenerate → same
baseline behaviour; d) delete the last AI turn whose predecessor is your command →
state rolls back past the snapshotless user message; re-running the command sees
pre-turn state.

- **PASS:** HP/room/contents correct after each; footer text on each swipe matches its
  own branch (the swipe-copy write — seam #1).

## 5. Pre-port chat compatibility (the migration-is-free claim)

Open an existing TH-era playtest chat (the copy).

- **PASS:** state is simply THERE (`/dungeon-debug`, footer, panels all read it);
  swiping back over old messages restores old snapshots (message-scope shape is
  TH-identical). No re-chargen, no reset.

## 6. Chat switching (seam #2 — new semantics)

Chat A (mid-game) → chat B (different game or fresh) → back to A, without reloading
the page.

- **PASS:** injection + display panel + shells re-derive per chat each time; no state
  bleed; fresh chat still triggers chargen.

## 7. Shells + controls

- Wand menu (⋆ next to input) has **Display / Cabinet / Mobile** entries; the
  Extensions settings drawer has a **DungeonState** panel with the same toggles.
- `/display` `/cabinet` `/mobile` `/map` `/character` `/inventory` `/dungeon-debug`
  all registered.
- **PASS:** Display panel toggles + refreshes per turn AND on rewind; Cabinet engages
  ≥1024px, restores pixel-perfect on exit; on the **phone** (same user account — the
  extension is server-side, it's already there; just reload) the mobile shell mounts,
  drawer tiles render, and the width-banded handoff works.

## 8. Phone dev loop (the port's payoff)

On the phone: Extensions → Manage → DungeonState → **Update** after a push to
`extension-port`.

- **PASS:** version stamp in the console changes to the new commit. No desktop, no
  script pasting.

## 9. Coexistence guard (optional but quick)

Load the NEW TH bundle (`npm run build:script` → paste `dist/dungeonstate.js` into a
TH script) while the extension is active, open a chat.

- **PASS:** console shows `[DungeonState] extension v… already owns this page —
  Tavern Helper script bootstrap skipped.` and turns apply ONCE.

---

## Known/accepted

- Chat saves are debounced (~0.8 s) after snapshot writes — killing the app instantly
  after a turn can lose that turn's snapshot (same exposure the TH build had).
- The settings-drawer panel is buttons-only v1 (no checkbox state); the shells' sticky
  prefs are unchanged (localStorage).
- `dist/index.js` must be rebuilt + committed when src changes (`npm run
  build:extension`) — the phone Update pulls the COMMITTED bundle, not your working
  tree. CI does not yet check for a stale bundle (candidate follow-up).

## On full pass

Merge `extension-port` → `main`; then per assessment decision #1: retire the TH build
target (`build:script`, LOADING.md paste flow) in a follow-up, create the `release`
branch (manifest + dist) and set it as the repo's GitHub default (Settings →
Branches), per RELEASING.md.
