/**
 * runtime.ts — the platform-independent per-turn wiring (the bridge that makes the
 * pure core playable inside SillyTavern), with M5 rewind safety.
 *
 * `createRuntime(deps)` takes every external capability injected, so tests can drive
 * it with fakes (no SillyTavern, no globals). It registers the per-turn handlers, the
 * [CURRENT STATE] injection, and the rewind snapshots. The bootstraps that read the
 * real environment and build these deps live in `src/platform/` — `tavern-helper.ts`
 * (the original TH script-scope bridge) and `st-extension.ts` (the native SillyTavern
 * extension, spec'd in DungeonState-extension-port-spec.md).
 *
 * Apply path (M5): mutations are applied on `MESSAGE_RECEIVED` (which hands an explicit
 * message_id + type), NOT the iframe `GENERATION_ENDED` text event — so we can snapshot
 * the post-turn state onto the exact producing message/swipe and tell swipes/regens apart.
 *
 * Injection mechanism (design §6): the Phase-2 preset reads an injected `[CURRENT STATE]`
 * block (no `{{dungeon_state}}` macro). We push it as a persistent system injection
 * (`injectPrompts` → `setExtensionPrompt`, keyed by a stable id) and refresh it each turn.
 */
import type { ApplyResult } from './applier.js';
import { emptyDungeon } from './schema.js';
import { baselineBefore, type Timeline } from './rewind.js';
import { processMessage, renderInjection, writeDungeon, type VariableStore } from './store.js';
import { embedFooter, renderFooter } from './footer.js';
import { resolveSprites } from './sprites.js';
import { DEFAULT_PACK, type SpritePack } from './pack.js';
import { DEFAULT_LIBRARY, type CartridgeLibrary } from './library.js';

/** Shape of a Tavern Helper prompt injection (subset of its InjectionPrompt we use). */
export interface InjectPrompt {
  id: string;
  position: 'in_chat' | 'none';
  depth: number;
  role: 'system' | 'user' | 'assistant';
  content: string;
}

/** The event ids the runtime listens on (resolved from Tavern Helper's tavern_events). */
export interface RuntimeEvents {
  MESSAGE_RECEIVED: string;
  GENERATION_STARTED: string;
  MESSAGE_SWIPED: string;
  MESSAGE_DELETED: string;
}

export interface RuntimeDeps {
  store: VariableStore;
  /** Swipe-indexed message-scope snapshot access (the only ST-touching rewind surface). */
  timeline: Timeline;
  /** Read the final text of a committed message (for the apply path). */
  getMessageText: (messageId: number) => string;
  /** Rewrite a committed message's text — used to embed the script-rendered MUD footer.
   *  Optional: when absent the footer is simply not shown (state still applies normally). */
  setMessageText?: (messageId: number, text: string) => void;
  /** Tavern Helper `eventOn`. */
  eventOn: (event: string, listener: (...args: any[]) => void) => unknown;
  /** Tavern Helper `eventMakeFirst` (so swipe-restore runs before other listeners). */
  eventMakeFirst?: (event: string, listener: (...args: any[]) => void) => unknown;
  /** Tavern Helper `injectPrompts`. */
  injectPrompts: (prompts: InjectPrompt[], options?: { once?: boolean }) => unknown;
  events: RuntimeEvents;
  /** Sprite pack the resolver locks against (M7). Defaults to the bundled pack. */
  pack?: SpritePack;
  /** Cartridge library the injection selects from (§13). Defaults to the bundled library. */
  library?: CartridgeLibrary;
  /** Logger for blocked/desync notes (default no-op). */
  warn?: (msg: string) => void;
}

export interface Runtime {
  store: VariableStore;
  /** Re-render and push the [CURRENT STATE] injection from current stored state. */
  refreshInjection: () => void;
  /** Apply a received message's mutations, persist, snapshot, and refresh injection. */
  onMessageReceived: (messageId: number, type: string) => ApplyResult | undefined;
  /** Reset chat scope to the pre-turn baseline before a swipe/regenerate generation. */
  onGenerationStarted: (type: string, dryRun?: boolean) => void;
  /** Restore a navigated-to swipe's snapshot into chat scope. */
  onMessageSwiped: (messageId: number) => void;
  /** Restore the new tail's snapshot after a deletion. */
  onMessageDeleted: (messageId: number) => void;
  /** Register a listener fired after every state-changing refresh (turns AND rewind). The
   *  live display panel (M8) hooks here so it can never disagree with the chat. */
  onRefresh: (fn: () => void) => void;
}

/** Stable id so re-injecting overwrites the previous block instead of stacking. */
export const INJECTION_ID = 'dungeon_state';
/** Inject near the bottom of the prompt — authoritative and recent (tune during playtest). */
export const INJECTION_DEPTH = 1;

/**
 * Generation `type`s that must NOT drive a state apply: out-of-band or partial outputs
 * whose text isn't a normal turn emission. Everything else is processed.
 */
const SKIP_RECEIVED_TYPES = new Set(['quiet', 'impersonate', 'continue', 'append', 'appendFinal']);

/**
 * Build identity, stamped into the bundle by `tools/build-script.mjs` (esbuild `define`) and
 * logged on init so you can confirm which build SillyTavern actually loaded — it matches the
 * banner at the very top of `dist/dungeonstate.js`. Falls back to 'dev' under Vitest/tsc,
 * where the define isn't applied (the `typeof` guard keeps that reference safe).
 */
declare const __DUNGEONSTATE_VERSION__: string;
export const VERSION = typeof __DUNGEONSTATE_VERSION__ === 'string' ? __DUNGEONSTATE_VERSION__ : 'dev';

/**
 * Wire the per-turn pipeline + rewind to injected dependencies. Pure of SillyTavern:
 * every external capability is passed in, so this is fully unit-testable.
 */
export function createRuntime(deps: RuntimeDeps): Runtime {
  const warn = deps.warn ?? (() => {});
  const pack = deps.pack ?? DEFAULT_PACK;
  const library = deps.library ?? DEFAULT_LIBRARY;
  // Listeners fired after every state-changing refresh (per-turn apply + every rewind path).
  const refreshListeners: Array<() => void> = [];

  const refreshInjection = (): void => {
    deps.injectPrompts([
      {
        id: INJECTION_ID,
        position: 'in_chat',
        depth: INJECTION_DEPTH,
        role: 'system',
        content: renderInjection(deps.store, warn, library),
      },
    ]);
    for (const fn of refreshListeners) {
      try {
        fn();
      } catch (err) {
        warn(`[DungeonState] refresh listener failed: ${err}`);
      }
    }
  };

  const onMessageReceived = (messageId: number, type: string): ApplyResult | undefined => {
    if (SKIP_RECEIVED_TYPES.has(type)) return undefined;
    const result = processMessage(deps.store, deps.getMessageText(messageId), { warn });
    // M7: lock a sprite onto any newly-introduced combat mob (pure, idempotent). When it
    // changes the tree, persist the resolved version so the lock survives and the snapshot/
    // footer/injection all read the SAME state. resolveSprites returns its input unchanged on
    // non-combat turns, so this adds no write then.
    const resolved = resolveSprites(result.dungeon, pack);
    if (resolved !== result.dungeon) {
      writeDungeon(deps.store, resolved);
      result.dungeon = resolved;
    }
    // Snapshot the post-turn state onto this exact message/swipe so the timeline owns it.
    deps.timeline.writeSnapshot(messageId, result.dungeon);
    // Render the MUD status footer from the APPLIED state and embed it into the message — the
    // script owns the footer now, so the model's last output is the <UpdateDungeon> block (it
    // can no longer mistake a terminal-looking footer for the end of its turn).
    if (deps.setMessageText) {
      const footer = renderFooter(result.dungeon);
      if (footer) deps.setMessageText(messageId, embedFooter(deps.getMessageText(messageId), footer));
    }
    refreshInjection();
    return result;
  };

  const onGenerationStarted = (type: string, dryRun = false): void => {
    if (dryRun) return;
    // A swipe-generate or regenerate re-rolls the LAST message: roll chat scope back to
    // the pre-turn baseline (the preceding message's snapshot) so deltas don't double-apply.
    if (type === 'swipe' || type === 'regenerate') {
      const baseline = baselineBefore(deps.timeline, deps.timeline.lastIndex()) ?? emptyDungeon();
      writeDungeon(deps.store, baseline);
    }
    refreshInjection();
  };

  const onMessageSwiped = (messageId: number): void => {
    const snap = deps.timeline.readSnapshot(messageId);
    if (snap === undefined) return; // empty new swipe → GENERATION_STARTED('swipe') resets baseline
    writeDungeon(deps.store, snap);
    refreshInjection();
  };

  const onMessageDeleted = (_messageId: number): void => {
    // After deletion the new tail is often the USER command that preceded the deleted AI turn,
    // and user messages carry no snapshot — so reading the exact 'latest' returns undefined and
    // leaves the deleted turn's mutations in chat scope. Scan back to the nearest snapshot at or
    // before the new tail (the same baseline logic regenerate/swipe use), falling back to a fresh
    // dungeon if none remains (deleted back to the start → chargen re-fires).
    const baseline = baselineBefore(deps.timeline, deps.timeline.lastIndex() + 1) ?? emptyDungeon();
    writeDungeon(deps.store, baseline);
    refreshInjection();
  };

  deps.eventOn(deps.events.MESSAGE_RECEIVED, (id: unknown, type: unknown) =>
    onMessageReceived(Number(id), String(type ?? 'normal')),
  );
  deps.eventOn(deps.events.GENERATION_STARTED, (type: unknown, _opt: unknown, dryRun: unknown) =>
    onGenerationStarted(String(type ?? ''), Boolean(dryRun)),
  );
  // Restore-on-swipe should run before other listeners read chat scope.
  (deps.eventMakeFirst ?? deps.eventOn)(deps.events.MESSAGE_SWIPED, (id: unknown) => onMessageSwiped(Number(id)));
  deps.eventOn(deps.events.MESSAGE_DELETED, (id: unknown) => onMessageDeleted(Number(id)));

  // Seed the very first injection now: a fresh chat has empty/seed state, and the
  // preset's chargen gate fires precisely when [CURRENT STATE] shows no character.
  refreshInjection();

  return {
    store: deps.store,
    refreshInjection,
    onMessageReceived,
    onGenerationStarted,
    onMessageSwiped,
    onMessageDeleted,
    onRefresh: fn => refreshListeners.push(fn),
  };
}

// The environment-reading bootstraps live in src/platform/ (tavern-helper.ts and
// st-extension.ts) — each builds RuntimeDeps from its platform and calls createRuntime.
