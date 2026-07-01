/**
 * mockup-entry.ts — the M9 Cabinet LOOK-ITERATION harness (Phase A, throwaway-grade).
 * Bundled by tools/build-mockup.mjs into a single dist/cabinet-mockup.html you open in a
 * plain browser: a fixture dungeon rendered through the REAL `renderCabinet` + the real
 * sprite pack, with canned narration standing in for ST's chat and a fake `>` input that
 * echoes. Nothing here ships to SillyTavern — Phase B replaces the stand-ins by rehoming
 * `#sheld`/`#form_sheld` into the same slots.
 */
import { renderCabinet } from '../src/cabinet.js';
import { DungeonSchema } from '../src/schema.js';
import { renderFooter } from '../src/footer.js';
import { fillSprites, resolveSprites } from '../src/sprites.js';
import { DEFAULT_PACK } from '../src/pack.js';
import { PALETTE as C, esc, FONT_IMPORT_CSS } from '../src/style.js';

// ---------- fixture world: mid-delve, torch burning, a fight in progress ----------

function fixture() {
  return DungeonSchema.parse({
    meta: { turn: 23, depth: 1 },
    light: { source: 'Torch', ticks_remaining: 22 },
    player: {
      name: 'Bramble',
      class: 'Cleric',
      level: 3,
      hp: { cur: 17, max: 24 },
      defense: 14,
      stats: { str: 13, dex: 9, con: 14, int: 10, wis: 16, cha: 11 },
      skills: {
        Athletics: { rank: 2, marks: 1, marks_needed: 7 },
        Lore: { rank: 1, marks: 3, marks_needed: 5 },
        Stealth: { rank: 0, marks: 2, marks_needed: 3 },
      },
      conditions: [{ name: 'bleeding', ticks: 2 }],
      location: 'R04',
    },
    inventory: [
      { id: 'torch_1', name: 'Torch', lit: true, fuel: 22 },
      { id: 'torch_2', name: 'Torch', fuel: 40 },
      { id: 'mace', name: 'Iron Mace', equipped: true },
      { id: 'chain_shirt', name: 'Chain Shirt', worn: true },
      { id: 'rations', name: 'Rations', qty: 3 },
      { id: 'rusty_key', name: 'Rusty Key', notes: 'taken from the drowned porter' },
      { id: 'rope', name: 'Hempen Rope (50 ft)' },
    ],
    rooms: {
      R01: {
        id: 'R01',
        name: 'Entry Hall',
        depth: 1,
        ambient_light: 'grey daylight through the broken doors',
        exits: {
          north: { to: 'R02', type: 'archway' },
          east: { to: 'R03', type: 'door', state: 'open' },
        },
      },
      R02: {
        id: 'R02',
        name: 'Collapsed Gallery',
        depth: 1,
        exits: {
          south: { to: 'R01', type: 'archway' },
          north: { to: null, type: 'crawlspace' },
          east: { to: 'R04', type: 'door', state: 'broken' },
        },
      },
      R03: {
        id: 'R03',
        name: 'Flooded Cistern',
        depth: 1,
        contents: [{ id: 'cistern_wheel', name: 'Rusted Sluice Wheel', kind: 'feature' }],
        exits: {
          west: { to: 'R01', type: 'door', state: 'open' },
          north: { to: 'R04', type: 'archway' },
        },
      },
      R04: {
        id: 'R04',
        name: 'Reliquary of the Drowned Queen',
        depth: 1,
        contents: [
          { id: 'queen_altar', name: 'Barnacled Altar', kind: 'feature' },
          { id: 'goblin_2_corpse', name: 'Goblin corpse', kind: 'corpse' },
        ],
        exits: {
          south: { to: 'R03', type: 'archway' },
          west: { to: 'R02', type: 'door', state: 'broken' },
          east: { to: null, type: 'portcullis', state: 'locked', lock: 'key', lock_revealed: true },
          down: { to: null, type: 'stairs_down', category: 'vertical' },
        },
      },
    },
    bestiary: {
      goblin: {
        sprite_fragment: 'wiry green-skinned raider, cracked leather, jagged knife',
        hp_base: 8,
        defense: 12,
        tags: ['humanoid', 'small', 'fanged', 'clawed'],
      },
    },
    combat: {
      active: true,
      mobs: [{ id: 'goblin_1', type: 'goblin', name: 'Goblin Skirmisher', hp_cur: 5, hp_max: 8, status: 'bloodied' }],
    },
  });
}

// ---------- canned narration (stands in for ST's rehomed #chat) ----------

function prose(text: string): string {
  return (
    `<p style="font-family:'VT323',monospace;font-size:18px;line-height:1.35;` +
    `color:${C.text};margin:0 0 12px">${text}</p>`
  );
}

function command(text: string): string {
  return (
    `<div style="font-family:'VT323',monospace;font-size:18px;color:${C.amber};` +
    `margin:14px 0 10px">&gt; ${esc(text)}</div>`
  );
}

function footerBlock(text: string): string {
  if (!text) return '';
  return (
    `<pre style="font-family:'VT323',monospace;font-size:16px;color:${C.dim};` +
    `background:${C.bg};border:1px solid ${C.frameDk};border-radius:2px;` +
    `padding:8px 10px;margin:0 0 12px;white-space:pre-wrap">${esc(text)}</pre>`
  );
}

function cannedChat(d: ReturnType<typeof fixture>): string {
  return (
    command('push through the broken door into the reliquary') +
    prose(
      `The door gives on the second shove, rotten wood folding around your shoulder. Torchlight ` +
        `spills into a long vaulted chamber and finds water first — a black, knee-deep sheet of it, ` +
        `still as glass — then the altar rising from it, crusted with barnacles a hundred miles from ` +
        `any sea. Something that was once a queen lies in effigy atop it, hands folded over a sword ` +
        `of green bronze.`,
    ) +
    prose(
      `You are not alone. A goblin crouches on the altar steps, prying at the effigy's fingers ` +
        `with a jagged knife. It freezes. You freeze. The torch hisses. Then it comes off the steps ` +
        `shrieking, knife low, splashing through the black water toward you.`,
    ) +
    command('meet it — mace to the ribs') +
    prose(
      `You let it close and step <i>into</i> the lunge. The mace comes around flat and hard ` +
        `<span style="color:${C.dim}">(d20+3 = 17 — hit, 5 damage)</span> and the skirmisher folds ` +
        `sideways with a wet crack, staggering back against the altar steps. It is bleeding badly, ` +
        `but its eyes have gone past you — to the doorway, measuring its run.`,
    ) +
    footerBlock(renderFooter(d))
  );
}

// ---------- mount ----------

function mount(): void {
  const d = resolveSprites(fixture(), DEFAULT_PACK); // lock the goblin's sprite exactly as the runtime would
  const root = document.getElementById('root');
  if (!root) return;

  // Same webfonts the real bootstrap injects (Silkscreen chrome / VT323 prose).
  const fontStyle = document.createElement('style');
  fontStyle.textContent = FONT_IMPORT_CSS;
  document.head.appendChild(fontStyle);

  root.innerHTML = renderCabinet(d);

  const chatSlot = root.querySelector('[data-cabinet-chat-slot]');
  if (chatSlot) {
    chatSlot.innerHTML = cannedChat(d);
    chatSlot.scrollTop = chatSlot.scrollHeight;
  }

  fillSprites(root, DEFAULT_PACK);

  // Fake input: echo the command into the log so typing "feels" right during look iteration.
  const input = root.querySelector<HTMLInputElement>('.ds-cab-fakein');
  input?.addEventListener('keydown', ev => {
    if (ev.key !== 'Enter' || !input.value.trim() || !chatSlot) return;
    chatSlot.insertAdjacentHTML('beforeend', command(input.value.trim()) + prose('<i>(mockup — no narrator here)</i>'));
    chatSlot.scrollTop = chatSlot.scrollHeight;
    input.value = '';
  });

  const exit = root.querySelector('[data-cabinet-exit]');
  exit?.addEventListener('click', () => alert('In SillyTavern this returns you to the normal chat.'));

  // Layout debug (headless screenshot runs): computed geometry of the key boxes.
  const dbg = (label: string, el: Element | null): void => {
    if (!el) return console.log(`[mockup] ${label}: MISSING`);
    const cs = getComputedStyle(el as HTMLElement);
    const r = (el as HTMLElement).getBoundingClientRect();
    console.log(
      `[mockup] ${label}: ${Math.round(r.width)}x${Math.round(r.height)} display=${cs.display} flex=${cs.flex} minH=${cs.minHeight} overflow=${cs.overflow}`,
    );
  };
  console.log(`[mockup] stylesheets=${document.styleSheets.length}`);
  dbg('pane.viewport', root.querySelector('.ds-cab-viewport'));
  dbg('card.viewport', root.querySelector('.ds-cab-viewport > div'));
  dbg('scene', root.querySelector('[data-viewport]'));
  dbg('pane.char', root.querySelector('.ds-cab-char'));
  dbg('card.char', root.querySelector('.ds-cab-char > div'));
}

mount();
