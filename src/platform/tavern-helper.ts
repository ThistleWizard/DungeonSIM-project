/**
 * platform/tavern-helper.ts — the Tavern Helper script-scope bootstrap, moved verbatim
 * out of runtime.ts by the extension port (spec §2.1). This is the entry point of
 * `npm run build:script` (the TH script-manager bundle) and the one file that touches
 * TH's injected iframe globals.
 *
 * Reads the real Tavern Helper globals off `globalThis`, builds chat-scope +
 * message-scope adapters, and calls `createRuntime`. Self-guards: outside Tavern
 * Helper (e.g. Vitest / plain Node) it no-ops, so importing this module is harmless.
 * Retirement note (assessment decision 1): this target retires once the native
 * extension live-verifies; until then the coexistence guard keeps the transition
 * sessions from double-applying.
 */
import { tavernButtonHost } from '../buttons.js';
import { dawnlikeCharacterPack } from '../packs/dawnlike.js';
import { createRuntime, VERSION, type RuntimeDeps } from '../runtime.js';
import { type Dungeon, ROOT_KEY } from '../schema.js';
import type { Timeline } from '../rewind.js';
import { makeStore } from '../store.js';
import { claimPage } from './guard.js';
import { wireShells } from './shells.js';

/** A Tavern Helper message-scope variable option. */
type MessageOption = { type: 'message'; message_id: number | 'latest' };
type ChatOption = { type: 'chat' };

/** The Tavern Helper globals the bootstrap consumes (all injected into the script iframe). */
interface TavernGlobals {
  getVariables: (opt: ChatOption | MessageOption) => Record<string, any>;
  replaceVariables: (vars: Record<string, any>, opt: ChatOption | MessageOption) => void;
  getChatMessages: (range: string | number, options?: any) => Array<{ message?: string }>;
  setChatMessages: (
    messages: Array<{ message_id: number; message: string }>,
    options?: { refresh?: 'none' | 'affected' | 'all' },
  ) => Promise<void>;
  getLastMessageId: () => number;
  eventOn: RuntimeDeps['eventOn'];
  eventMakeFirst: RuntimeDeps['eventOn'];
  injectPrompts: RuntimeDeps['injectPrompts'];
  tavern_events: Record<string, string>;
  toastr?: { warning: (msg: string) => void };
}

export function bootstrap(): void {
  const g = globalThis as unknown as Partial<TavernGlobals>;
  // Not inside Tavern Helper (unit tests / plain Node): do nothing.
  if (typeof g.getVariables !== 'function' || typeof g.eventOn !== 'function') return;

  // Coexistence guard: if the native extension already owns this SillyTavern page,
  // refuse — two runtimes on one chat would apply every turn twice. Uninstall or
  // disable this Tavern Helper script; it is superseded by the extension.
  const holder = claimPage(`tavern-helper script ${VERSION}`);
  if (holder) {
    console.info(`[DungeonState] ${holder} already owns this page — Tavern Helper script bootstrap skipped.`);
    return;
  }

  try {
    const store = makeStore(
      () => g.getVariables!({ type: 'chat' }),
      v => g.replaceVariables!(v, { type: 'chat' }),
    );

    const timeline: Timeline = {
      lastIndex: () => (typeof g.getLastMessageId === 'function' ? g.getLastMessageId() : -1),
      readSnapshot: (messageId): Dungeon | undefined => {
        try {
          const vars = g.getVariables!({ type: 'message', message_id: messageId });
          const snap = vars?.[ROOT_KEY];
          return snap === undefined ? undefined : (snap as Dungeon);
        } catch {
          return undefined; // out-of-range / no variables yet
        }
      },
      writeSnapshot: (messageId, dungeon): void => {
        const vars = g.getVariables!({ type: 'message', message_id: messageId });
        vars[ROOT_KEY] = dungeon;
        g.replaceVariables!(vars, { type: 'message', message_id: messageId });
      },
    };

    const getMessageText = (messageId: number): string => g.getChatMessages?.(messageId)?.[0]?.message ?? '';

    // Embed the script-rendered footer back into the message (re-renders the affected bubble).
    // Fire-and-forget: setChatMessages is async but the apply path is sync and doesn't depend
    // on the rewrite completing. Guarded so a missing API just skips the footer.
    const setMessageText =
      typeof g.setChatMessages === 'function'
        ? (messageId: number, text: string): void => {
            void g.setChatMessages!([{ message_id: messageId, message: text }], { refresh: 'affected' });
          }
        : undefined;

    const toastr = g.toastr;
    const warn = (msg: string): void => {
      console.warn(msg);
      if (toastr && /^\[(BLOCKED|DESYNC)]/.test(msg)) toastr.warning(msg);
    };

    const te = g.tavern_events ?? {};
    const runtime = createRuntime({
      store,
      timeline,
      getMessageText,
      setMessageText,
      eventOn: g.eventOn!,
      eventMakeFirst: g.eventMakeFirst,
      injectPrompts: g.injectPrompts!,
      events: {
        MESSAGE_RECEIVED: te.MESSAGE_RECEIVED ?? 'message_received',
        GENERATION_STARTED: te.GENERATION_STARTED ?? 'generation_started',
        MESSAGE_SWIPED: te.MESSAGE_SWIPED ?? 'message_swiped',
        MESSAGE_DELETED: te.MESSAGE_DELETED ?? 'message_deleted',
      },
      pack: dawnlikeCharacterPack,
      warn,
    });
    wireShells(runtime, store, warn, tavernButtonHost(g as any, 'replace-first'));
    console.info(
      `[DungeonState] ${VERSION} — runtime initialised (chat-scope state, message-scope rewind, [CURRENT STATE] injection, /map /character /inventory, Gold Box display panel, /cabinet shell, /mobile shell).`,
    );
  } catch (err) {
    console.error('[DungeonState] failed to initialise:', err);
  }
}

bootstrap();
