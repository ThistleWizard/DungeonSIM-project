/**
 * platform-st.test.ts — the native-extension bootstrap against a fake
 * `SillyTavern.getContext()` (extension-port spec §4). Everything here drives
 * `bootstrapExtension` the way ST does: through events and the context object.
 *
 * The two ported semantics get explicit coverage: context re-read per access
 * (chat_metadata is REASSIGNED per chat switch) and CHAT_CHANGED re-seeding the
 * injection (the extension boots once per page; TH scripts re-booted per chat).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DungeonSchema, ROOT_KEY, type Dungeon } from '../src/schema.js';
import { bootstrapExtension, type StContext } from '../src/platform/st-extension.js';
import { bootstrap as bootstrapTavern } from '../src/platform/tavern-helper.js';
import { claimPage } from '../src/platform/guard.js';
import { tavernButtonHost } from '../src/buttons.js';

const upd = (...lines: string[]) => ['narration', '<UpdateDungeon>', ...lines, '</UpdateDungeon>'].join('\n');
const seedHp = (hp: number): Dungeon =>
  DungeonSchema.parse({ player: { hp: { cur: hp, max: 10 } }, rooms: { R01: { id: 'R01', name: 'Entry' } } });

type ChatMessage = NonNullable<StContext['chat']>[number];

/** A fake SillyTavern page: context object + synchronously-emitting event source. */
function fakeSt() {
  const listeners = new Map<string, Array<(...args: any[]) => void>>();
  const eventSource = {
    on: (e: string, fn: (...args: any[]) => void) => {
      listeners.set(e, [...(listeners.get(e) ?? []), fn]);
    },
    makeFirst: (e: string, fn: (...args: any[]) => void) => {
      listeners.set(e, [fn, ...(listeners.get(e) ?? [])]);
    },
  };
  const emit = (e: string, ...args: any[]) => {
    for (const fn of listeners.get(e) ?? []) fn(...args);
  };

  const st = {
    chat: [] as ChatMessage[],
    chatMetadata: { variables: {} as Record<string, any> } as { variables?: Record<string, any> },
    saveMetadataDebounced: vi.fn(),
    saveChat: vi.fn(async () => {}),
    setExtensionPrompt: vi.fn(),
    updateMessageBlock: vi.fn(),
    eventTypes: {
      MESSAGE_RECEIVED: 'message_received',
      GENERATION_STARTED: 'generation_started',
      MESSAGE_SWIPED: 'message_swiped',
      MESSAGE_DELETED: 'message_deleted',
      CHAT_CHANGED: 'chat_id_changed',
      APP_READY: 'app_ready',
    },
    eventSource,
  };

  const globals = { SillyTavern: { getContext: () => st as unknown as StContext } };
  return { st, emit, globals };
}

const dungeonVar = (st: ReturnType<typeof fakeSt>['st']): Dungeon =>
  DungeonSchema.parse(st.chatMetadata.variables?.[ROOT_KEY]);

beforeEach(() => {
  delete (globalThis as any).__DUNGEONSTATE_ACTIVE__;
});

describe('bootstrapExtension — guards', () => {
  it('no-ops outside SillyTavern', () => {
    expect(bootstrapExtension({})).toBeUndefined();
  });

  it('refuses when another DungeonState instance owns the page (coexistence guard)', () => {
    expect(claimPage('tavern-helper script vX')).toBeUndefined(); // first claim wins
    const { globals } = fakeSt();
    expect(bootstrapExtension(globals)).toBeUndefined();
  });

  it('claims the page so a Tavern Helper script bootstrap then refuses', () => {
    const { globals } = fakeSt();
    expect(bootstrapExtension(globals)).toBeDefined();
    expect(claimPage('tavern-helper script vX')).toMatch(/^extension /);
  });
});

describe('bootstrapExtension — chat-scope store', () => {
  it('reads and writes chat_metadata.variables and debounce-saves metadata', () => {
    const { st, emit, globals } = fakeSt();
    st.chatMetadata.variables = { [ROOT_KEY]: seedHp(10), other_ext: 'kept' };
    const handle = bootstrapExtension(globals)!;

    st.chat[1] = { mes: upd("_.set('player.hp.cur', 10, 6);//hit") };
    emit('message_received', 1, 'normal');

    expect(dungeonVar(st).player.hp.cur).toBe(6);
    expect(st.chatMetadata.variables.other_ext).toBe('kept'); // sibling variables preserved
    expect(st.saveMetadataDebounced).toHaveBeenCalled();
    expect(handle.store.read()[ROOT_KEY]).toBeDefined();
  });

  it('never caches the context: a write lands in the CURRENT chatMetadata after a chat switch', () => {
    const { st, emit, globals } = fakeSt();
    st.chatMetadata.variables = { [ROOT_KEY]: seedHp(10) };
    bootstrapExtension(globals)!;

    // ST swaps chat_metadata wholesale on chat switch (script.js:7435).
    const newMeta = { variables: { [ROOT_KEY]: seedHp(3) } };
    st.chatMetadata = newMeta;
    emit('chat_id_changed', 'chat-b');

    st.chat[0] = { mes: upd("_.set('player.hp.cur', 3, 2);//hit") };
    emit('message_received', 0, 'normal');

    expect(DungeonSchema.parse(newMeta.variables[ROOT_KEY]).player.hp.cur).toBe(2);
  });
});

describe('bootstrapExtension — message-scope snapshots (timeline)', () => {
  it('snapshots the post-turn dungeon at chat[mid].variables[swipe_id] and debounce-saves the chat', () => {
    const { st, emit, globals } = fakeSt();
    st.chatMetadata.variables = { [ROOT_KEY]: seedHp(10) };
    bootstrapExtension(globals)!;

    st.chat[0] = { mes: '', variables: [{ [ROOT_KEY]: seedHp(10) }] };
    st.chat[1] = { mes: upd("_.set('player.hp.cur', 10, 6);//hit"), swipe_id: 1, swipes: ['a', 'b'] };
    emit('message_received', 1, 'normal');

    const vars = st.chat[1].variables as Array<Record<string, any>>;
    expect(Array.isArray(vars)).toBe(true);
    expect(vars[1][ROOT_KEY].player.hp.cur).toBe(6); // indexed by the CURRENT swipe
    expect(st.saveChat).not.toHaveBeenCalled(); // debounced…
    return new Promise<void>(resolve =>
      setTimeout(() => {
        expect(st.saveChat).toHaveBeenCalled(); // …but it does fire
        resolve();
      }, 900),
    );
  });

  it('normalises TH-era object-shaped message variables to the swipe-indexed array, preserving them', () => {
    const { st, emit, globals } = fakeSt();
    st.chatMetadata.variables = { [ROOT_KEY]: seedHp(10) };
    bootstrapExtension(globals)!;

    // A pre-port chat: TH stored variables as {0: {...}} objects in some paths.
    st.chat[1] = {
      mes: upd("_.set('player.hp.cur', 10, 6);//hit"),
      swipe_id: 0,
      swipes: ['x'],
      variables: { 0: { th_era: 'kept' } } as any,
    };
    emit('message_received', 1, 'normal');

    const vars = st.chat[1].variables as Array<Record<string, any>>;
    expect(Array.isArray(vars)).toBe(true);
    expect(vars[0].th_era).toBe('kept'); // other snapshot keys survive
    expect(vars[0][ROOT_KEY].player.hp.cur).toBe(6);
  });

  it('regenerate rolls chat scope back to the pre-turn baseline read from message variables (M5)', () => {
    const { st, emit, globals } = fakeSt();
    st.chatMetadata.variables = { [ROOT_KEY]: seedHp(10) };
    bootstrapExtension(globals)!;

    st.chat[1] = { mes: '', variables: [{ [ROOT_KEY]: seedHp(10) }] }; // prior AI turn snapshot
    st.chat[2] = { mes: upd("_.add('player.hp.cur', -4);//first roll") };
    emit('message_received', 2, 'normal');
    expect(dungeonVar(st).player.hp.cur).toBe(6);

    emit('generation_started', 'regenerate', {}, false);
    expect(dungeonVar(st).player.hp.cur).toBe(10); // baseline restored — no double-apply
    st.chat[2].mes = upd("_.add('player.hp.cur', -3);//second roll");
    emit('message_received', 2, 'regenerate');
    expect(dungeonVar(st).player.hp.cur).toBe(7);
  });
});

describe('bootstrapExtension — footer embed (the version-sensitive seam)', () => {
  it('writes mes + the current swipe copy, re-renders the block, and applies state', () => {
    const { st, emit, globals } = fakeSt();
    st.chatMetadata.variables = { [ROOT_KEY]: seedHp(10) };
    bootstrapExtension(globals)!;

    const text = upd("_.add('meta.turn', 1);//tick");
    st.chat[1] = { mes: text, swipe_id: 1, swipes: ['other swipe', text] };
    emit('message_received', 1, 'normal');

    expect(st.chat[1].mes).toContain('ds-footer'); // footer embedded
    expect(st.chat[1].swipes![1]).toBe(st.chat[1].mes); // swipe copy stays in lockstep
    expect(st.chat[1].swipes![0]).toBe('other swipe'); // other swipes untouched
    expect(st.updateMessageBlock).toHaveBeenCalledWith(1, st.chat[1]);
  });
});

describe('bootstrapExtension — injection', () => {
  it('maps InjectPrompt onto setExtensionPrompt (IN_CHAT=1, SYSTEM=0, prefixed key)', () => {
    const { st, globals } = fakeSt();
    st.chatMetadata.variables = { [ROOT_KEY]: seedHp(10) };
    bootstrapExtension(globals)!;

    // createRuntime seeds one injection immediately.
    expect(st.setExtensionPrompt).toHaveBeenCalled();
    const [key, content, position, depth, scan, role] = st.setExtensionPrompt.mock.calls.at(-1)!;
    expect(key).toBe('DUNGEONSTATE_dungeon_state');
    expect(content).toContain('[CURRENT STATE');
    expect(content).toContain('HP 10/10');
    expect(position).toBe(1);
    expect(typeof depth).toBe('number');
    expect(scan).toBe(false);
    expect(role).toBe(0);
  });

  it('CHAT_CHANGED re-seeds the injection from the new chat (extension boots once per page)', () => {
    const { st, emit, globals } = fakeSt();
    st.chatMetadata.variables = { [ROOT_KEY]: seedHp(10) };
    bootstrapExtension(globals)!;
    expect(st.setExtensionPrompt.mock.calls.at(-1)![1]).toContain('HP 10/10');

    st.chatMetadata = { variables: { [ROOT_KEY]: seedHp(4) } };
    emit('chat_id_changed', 'chat-b');
    expect(st.setExtensionPrompt.mock.calls.at(-1)![1]).toContain('HP 4/10');
  });
});

describe('tavern-helper platform — coexistence + ButtonHost', () => {
  it('the TH bootstrap refuses when the extension owns the page', () => {
    expect(claimPage('extension vX')).toBeUndefined();
    const eventOn = vi.fn();
    Object.assign(globalThis, { getVariables: () => ({}), eventOn });
    try {
      bootstrapTavern();
      expect(eventOn).not.toHaveBeenCalled(); // refused before wiring anything
    } finally {
      delete (globalThis as any).getVariables;
      delete (globalThis as any).eventOn;
    }
  });

  it('tavernButtonHost replace-first reproduces the historical replace-then-append order', () => {
    const replace = vi.fn();
    const append = vi.fn();
    const onButton = vi.fn();
    const host = tavernButtonHost(
      { replaceScriptButtons: replace, appendInexistentScriptButtons: append, eventOnButton: onButton },
      'replace-first',
    )!;
    host.register('Display', () => {});
    host.register('Cabinet', () => {});
    host.register('Mobile', () => {});
    expect(replace).toHaveBeenCalledTimes(1);
    expect(replace).toHaveBeenCalledWith([{ name: 'Display', visible: true }]);
    expect(append).toHaveBeenCalledTimes(2);
    expect(onButton.mock.calls.map(c => c[0])).toEqual(['Display', 'Cabinet', 'Mobile']);
  });

  it('tavernButtonHost returns undefined without the TH globals (the "not inside TH" signal)', () => {
    expect(tavernButtonHost({}, 'replace-first')).toBeUndefined();
    expect(tavernButtonHost({ eventOnButton: () => {} }, 'append')).toBeUndefined();
  });
});
