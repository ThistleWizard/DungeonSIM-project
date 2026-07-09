/**
 * platform/st-extension.ts — the native SillyTavern UI-extension bootstrap
 * (DungeonState-extension-port-spec.md §2.1). Entry point of `npm run build:extension`
 * via src/index.ts; the file that finally drops the Tavern Helper runtime dependency.
 *
 * Coupling rule (spec §1): ST is touched ONLY through `globalThis.SillyTavern
 * .getContext()` plus two documented DOM mount points (#extensionsMenu wand menu,
 * #extensions_settings2 drawer). No imports into ST's module tree.
 *
 * The two semantics that differ from the Tavern Helper platform (spec §1) and how this
 * file carries them:
 *
 *   1. `chat_metadata` is REASSIGNED on every chat switch (`chat` is a stable array,
 *      mutated in place — but don't rely on the asymmetry). So nothing off the context
 *      is ever cached: every adapter closure calls `getContext()` at use time.
 *   2. The extension boots ONCE per page; TH scripts re-booted per chat (which
 *      re-seeded the injection for free). `CHAT_CHANGED` → `refreshInjection()`
 *      replaces that: injection, panels, shells and the chargen gate all re-derive
 *      from the new chat's variables through the existing refresh bus.
 *
 * Storage is byte-compatible with the TH-era builds (the decisive assessment finding):
 * chat scope IS `chat_metadata.variables`, message snapshots ARE
 * `chat[mid].variables[swipe_id]` — existing playtest chats keep their state, their
 * snapshots, and their rewind history with no migration.
 */
import type { ButtonHost } from '../buttons.js';
import { dawnlikeCharacterPack } from '../packs/dawnlike.js';
import { createRuntime, VERSION, type InjectPrompt, type Runtime } from '../runtime.js';
import { type Dungeon, ROOT_KEY } from '../schema.js';
import type { Timeline } from '../rewind.js';
import { makeStore, type VariableStore } from '../store.js';
import { claimPage } from './guard.js';
import { wireShells } from './shells.js';

/** The `SillyTavern.getContext()` subset this platform consumes (verified ST 1.16.0). */
export interface StContext {
  chat?: Array<{
    mes?: string;
    swipe_id?: number;
    swipes?: string[];
    variables?: Record<number, Record<string, any>> | Array<Record<string, any>>;
  }>;
  chatMetadata?: { variables?: Record<string, any> };
  saveMetadataDebounced?: () => void;
  saveChat?: () => Promise<void>;
  eventSource?: {
    on: (event: string, listener: (...args: any[]) => void) => void;
    makeFirst: (event: string, listener: (...args: any[]) => void) => void;
  };
  eventTypes?: Record<string, string>;
  setExtensionPrompt?: (key: string, value: string, position: number, depth: number, scan?: boolean, role?: number) => void;
  updateMessageBlock?: (messageId: number, message: unknown, options?: { rerenderMessage?: boolean }) => void;
}

export interface StGlobals {
  SillyTavern?: { getContext?: () => StContext };
  toastr?: { warning: (msg: string) => void };
  document?: Document;
}

/** setExtensionPrompt constants (script.js:455/465) — duck-typed, not imported. */
const POSITION: Record<InjectPrompt['position'], number> = { in_chat: 1, none: -1 };
const ROLE: Record<InjectPrompt['role'], number> = { system: 0, user: 1, assistant: 2 };

/** Debounce without lodash-at-module-scope: trailing-edge, one timer. */
function debounce(fn: () => void, ms: number): () => void {
  let t: ReturnType<typeof setTimeout> | undefined;
  return () => {
    if (t !== undefined) clearTimeout(t);
    t = setTimeout(fn, ms);
  };
}

/** What bootstrapExtension hands back (tests drive the runtime through this). */
export interface ExtensionHandle {
  runtime: Runtime;
  store: VariableStore;
}

/**
 * Build the runtime + shells against native SillyTavern. Injectable globals for tests;
 * the real entry (src/extension.ts) calls it bare. Self-guards outside ST.
 */
export function bootstrapExtension(globals?: StGlobals): ExtensionHandle | undefined {
  const g = (globals ?? (globalThis as any)) as StGlobals;
  const getCtx = (): StContext | undefined => g.SillyTavern?.getContext?.();
  if (!getCtx()) return undefined; // not inside SillyTavern (Vitest / plain Node): do nothing.

  // Coexistence guard: refuse if a Tavern Helper script build already owns the page
  // (can only happen if TH somehow booted first — normally extensions load earlier).
  const holder = claimPage(`extension ${VERSION}`);
  if (holder) {
    console.info(`[DungeonState] ${holder} already owns this page — extension bootstrap skipped.`);
    return undefined;
  }

  try {
    const toastr = g.toastr;
    const warn = (msg: string): void => {
      console.warn(msg);
      if (toastr && /^\[(BLOCKED|DESYNC)]/.test(msg)) toastr.warning(msg);
    };

    // Chat scope = chat_metadata.variables (semantic #1: re-read the context per access).
    const store = makeStore(
      () => getCtx()?.chatMetadata?.variables ?? {},
      vars => {
        const ctx = getCtx();
        if (!ctx?.chatMetadata) return;
        ctx.chatMetadata.variables = vars;
        ctx.saveMetadataDebounced?.();
      },
    );

    // Message scope = chat[mid].variables[swipe_id], Tavern Helper's exact shape, so
    // pre-port chats keep their snapshots. Writes normalise legacy object-shaped
    // `variables` to the swipe-indexed array the same way TH did (variables.ts:142).
    const saveChatSoon = debounce(() => void getCtx()?.saveChat?.(), 800);
    const timeline: Timeline = {
      lastIndex: () => (getCtx()?.chat?.length ?? 0) - 1,
      readSnapshot: (messageId): Dungeon | undefined => {
        const chat = getCtx()?.chat;
        const msg = chat?.[messageId === 'latest' ? chat.length - 1 : messageId];
        if (!msg) return undefined;
        const snap = (msg.variables as any)?.[msg.swipe_id ?? 0]?.[ROOT_KEY];
        return snap === undefined ? undefined : (snap as Dungeon);
      },
      writeSnapshot: (messageId, dungeon): void => {
        const msg = getCtx()?.chat?.[messageId];
        if (!msg) return;
        if (!Array.isArray(msg.variables)) {
          const prev = msg.variables as Record<number, Record<string, any>> | undefined;
          msg.variables = Array.from({ length: msg.swipes?.length ?? 1 }, (_, i) => prev?.[i] ?? {});
        }
        const sid = msg.swipe_id ?? 0;
        msg.variables[sid] = { ...(msg.variables[sid] ?? {}), [ROOT_KEY]: dungeon };
        saveChatSoon();
      },
    };

    const getMessageText = (messageId: number): string => getCtx()?.chat?.[messageId]?.mes ?? '';

    // Footer embed — the one version-sensitive seam (spec §1): write mes (+ the current
    // swipe's copy, or edits vanish on swipe round-trips), re-render the bubble, save.
    const setMessageText = (messageId: number, text: string): void => {
      const ctx = getCtx();
      const msg = ctx?.chat?.[messageId];
      if (!ctx || !msg) return;
      msg.mes = text;
      if (Array.isArray(msg.swipes)) msg.swipes[msg.swipe_id ?? 0] = text;
      try {
        ctx.updateMessageBlock?.(messageId, msg);
      } catch (err) {
        warn(`[DungeonState] footer re-render failed (state applied fine): ${err}`);
      }
      saveChatSoon();
    };

    const injectPrompts = (prompts: InjectPrompt[]): void => {
      const ctx = getCtx();
      for (const p of prompts) {
        ctx?.setExtensionPrompt?.(`DUNGEONSTATE_${p.id}`, p.content, POSITION[p.position] ?? 1, p.depth, false, ROLE[p.role] ?? 0);
      }
    };

    const et = getCtx()?.eventTypes ?? {};
    const eventOn = (event: string, listener: (...args: any[]) => void): void =>
      getCtx()?.eventSource?.on?.(event, listener);
    const runtime = createRuntime({
      store,
      timeline,
      getMessageText,
      setMessageText,
      eventOn,
      eventMakeFirst: (event, listener) => getCtx()?.eventSource?.makeFirst?.(event, listener),
      injectPrompts,
      events: {
        MESSAGE_RECEIVED: et.MESSAGE_RECEIVED ?? 'message_received',
        GENERATION_STARTED: et.GENERATION_STARTED ?? 'generation_started',
        MESSAGE_SWIPED: et.MESSAGE_SWIPED ?? 'message_swiped',
        MESSAGE_DELETED: et.MESSAGE_DELETED ?? 'message_deleted',
      },
      pack: dawnlikeCharacterPack,
      warn,
    });

    // Semantic #2: re-seed injection + panels from the newly loaded chat's variables.
    eventOn(et.CHAT_CHANGED ?? 'chat_id_changed', () => runtime.refreshInjection());

    const buttons = wandMenuButtonHost(g.document ?? (globalThis as any).document, warn);
    wireShells(runtime, store, warn, buttons);
    mountSettingsDrawer(g.document ?? (globalThis as any).document, buttons);
    console.info(
      `[DungeonState] ${VERSION} — native extension initialised (chat-scope state, message-scope rewind, [CURRENT STATE] injection, /map /character /inventory /dungeon-debug, Gold Box display panel, /cabinet shell, /mobile shell).`,
    );
    return { runtime, store };
  } catch (err) {
    console.error('[DungeonState] extension failed to initialise:', err);
    return undefined;
  }
}

// ---------- extension-owned UI surfaces (wand menu + settings drawer) ----------

const WAND_CONTAINER_ID = 'dungeonstate_wand_container';
const DRAWER_ID = 'dungeonstate_settings';

interface RegisteredButton {
  name: string;
  onClick: () => void;
}

/** A ButtonHost over the wand menu (the ⋆ next to the input bar) — the native stand-in
 *  for TH's input-bar script buttons. Keeps a registry so the settings drawer can offer
 *  the same toggles. DOM mounting is deferred/retried on APP_READY (a memorized ST
 *  event) because #extensionsMenu is built dynamically during init. */
export function wandMenuButtonHost(
  doc: Document | undefined,
  warn?: (msg: string) => void,
): ButtonHost & { registered: RegisteredButton[] } {
  const registered: RegisteredButton[] = [];

  const mount = (): void => {
    if (!doc) return;
    const menu = doc.getElementById('extensionsMenu');
    if (!menu) return;
    let container = doc.getElementById(WAND_CONTAINER_ID);
    if (!container) {
      container = doc.createElement('div');
      container.id = WAND_CONTAINER_ID;
      menu.appendChild(container);
    }
    for (const { name, onClick } of registered) {
      const id = `ds-wand-${name.toLowerCase()}`;
      if (doc.getElementById(id)) continue;
      const item = doc.createElement('div');
      item.id = id;
      item.className = 'list-group-item flex-container flexGap5 interactable';
      item.tabIndex = 0;
      item.innerHTML = `<div class="fa-solid fa-dungeon extensionsMenuExtensionButton"></div><span>${name}</span>`;
      item.addEventListener('click', onClick);
      container.appendChild(item);
    }
  };

  // #extensionsMenu may not exist yet when the extension activates; APP_READY is
  // memorized, so a late subscription still fires. Failing that, mount() re-runs on
  // every register call and is idempotent.
  try {
    const ctx = (globalThis as any).SillyTavern?.getContext?.();
    ctx?.eventSource?.on?.(ctx?.eventTypes?.APP_READY ?? 'app_ready', mount);
  } catch (err) {
    warn?.(`[DungeonState] wand menu deferred mount unavailable: ${err}`);
  }

  return {
    registered,
    register(name, onClick): void {
      if (registered.some(b => b.name === name)) return;
      registered.push({ name, onClick });
      mount();
    },
  };
}

/** The extension's settings-drawer panel (#extensions_settings2): version line + one
 *  button per registered shell toggle. No persistence of its own — the shells already
 *  own their sticky keys; these buttons call the exact same closures as the wand menu
 *  and the slash commands. */
export function mountSettingsDrawer(
  doc: Document | undefined,
  host: { registered: RegisteredButton[] },
): void {
  if (!doc) return;
  const mount = (): void => {
    const parent = doc.getElementById('extensions_settings2') ?? doc.getElementById('extensions_settings');
    if (!parent || doc.getElementById(DRAWER_ID)) return;
    const panel = doc.createElement('div');
    panel.id = DRAWER_ID;
    panel.innerHTML =
      `<div class="inline-drawer">` +
      `<div class="inline-drawer-toggle inline-drawer-header">` +
      `<b>DungeonState</b>` +
      `<div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div>` +
      `</div>` +
      `<div class="inline-drawer-content">` +
      `<small>${VERSION}</small>` +
      `<div class="flex-container" data-ds-toggles style="margin-top:8px;gap:6px;flex-wrap:wrap"></div>` +
      `<small>Slash commands: /map /character /inventory /display /cabinet /mobile /dungeon-debug</small>` +
      `</div></div>`;
    const row = panel.querySelector('[data-ds-toggles]')!;
    for (const { name, onClick } of host.registered) {
      const btn = doc.createElement('div');
      btn.className = 'menu_button interactable';
      btn.tabIndex = 0;
      btn.textContent = name;
      btn.addEventListener('click', onClick);
      row.appendChild(btn);
    }
    parent.appendChild(panel);
  };
  mount();
  if (!doc.getElementById(DRAWER_ID)) {
    try {
      const ctx = (globalThis as any).SillyTavern?.getContext?.();
      ctx?.eventSource?.on?.(ctx?.eventTypes?.APP_READY ?? 'app_ready', mount);
    } catch {
      /* drawer is a convenience surface; the slash commands always exist */
    }
  }
}
