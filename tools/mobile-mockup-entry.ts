/**
 * mobile-mockup-entry.ts — the MOBILE SHELL look-iteration harness (throwaway-grade, the M9
 * mockup's pattern at a phone viewport). A fixture dungeon rendered through the REAL
 * `renderMobileShell` + the real sprite pack, laid out in a fake ST-shaped column (strip /
 * chat / tab bar / input) with canned narration standing in for ST's chat. Nothing here
 * ships to SillyTavern — `bootstrapMobile` inserts the same regions into the real #sheld.
 *
 * URL hash picks the screenshot state:
 *   #rest (default) — drawers closed, chat dominant
 *   #map | #character | #inventory — that drawer open
 *   #dark — the no-light fixture (strip must conceal the scene)
 */
import { renderMobileShell, type DrawerId, type MobileOptions } from '../src/mobile.js';
import { renderFooter } from '../src/footer.js';
import { fillSprites, resolveSprites } from '../src/sprites.js';
import { DEFAULT_PACK } from '../src/pack.js';
import { PALETTE as C, esc, FONT_IMPORT_CSS } from '../src/style.js';
import { fixture } from './fixture.js';

// ---------- canned narration (stands in for ST's #chat) ----------

function prose(text: string): string {
  return (
    `<p style="font-family:'VT323',monospace;font-size:17px;line-height:1.35;` +
    `color:${C.text};margin:0 0 12px">${text}</p>`
  );
}

function command(text: string): string {
  return (
    `<div style="font-family:'VT323',monospace;font-size:17px;color:${C.amber};` +
    `margin:14px 0 10px">&gt; ${esc(text)}</div>`
  );
}

function footerBlock(text: string): string {
  if (!text) return '';
  return (
    `<pre style="font-family:'VT323',monospace;font-size:14px;color:${C.dim};` +
    `background:${C.bg};border:1px solid ${C.frameDk};border-radius:2px;` +
    `padding:8px 10px;margin:0 0 12px;white-space:pre-wrap">${esc(text)}</pre>`
  );
}

function cannedChat(d: ReturnType<typeof fixture>): string {
  return (
    command('push through the broken door into the reliquary') +
    prose(
      `The door gives on the second shove. Torchlight spills into a long vaulted chamber and ` +
        `finds water first — a black, knee-deep sheet of it — then the altar rising from it, ` +
        `crusted with barnacles a hundred miles from any sea.`,
    ) +
    prose(
      `A goblin crouches on the altar steps, prying at the effigy's fingers with a jagged ` +
        `knife. It freezes. You freeze. Then it comes off the steps shrieking, knife low.`,
    ) +
    command('meet it — mace to the ribs') +
    prose(
      `You step <i>into</i> the lunge. The mace comes around flat and hard ` +
        `<span style="color:${C.dim}">(d20+3 = 17 — hit, 5 damage)</span> and the skirmisher ` +
        `folds sideways with a wet crack. It is bleeding badly, but its eyes have gone past ` +
        `you — to the doorway, measuring its run.`,
    ) +
    footerBlock(renderFooter(d))
  );
}

// ---------- mount: a fake ST-shaped phone column driving the real shell ----------

const DRAWERS: DrawerId[] = ['map', 'character', 'inventory'];

function mount(): void {
  const hash = (location.hash || '#rest').slice(1);
  const dark = hash === 'dark';
  let d = resolveSprites(fixture(), DEFAULT_PACK);
  if (dark) {
    // No carried light, no ambient here: the strip must show the darkness rule.
    d = { ...d, light: null, inventory: d.inventory.map(i => ({ ...i, lit: false })) } as typeof d;
  }
  const view: MobileOptions = { activeDrawer: DRAWERS.includes(hash as DrawerId) ? (hash as DrawerId) : null };

  const fontStyle = document.createElement('style');
  fontStyle.textContent = FONT_IMPORT_CSS;
  document.head.appendChild(fontStyle);

  const sheld = document.getElementById('sheld')!;
  const chat = document.getElementById('chat')!;
  chat.innerHTML = cannedChat(d);

  const render = (): void => {
    // Distribute the shell's three regions exactly as bootstrapMobile does.
    sheld.querySelectorAll('[data-mob-strip],[data-mob-drawer],[data-mob-bar]').forEach(n => n.remove());
    const tpl = document.createElement('template');
    tpl.innerHTML = renderMobileShell(d, view);
    const strip = tpl.content.querySelector('[data-mob-strip]')!;
    const drawer = tpl.content.querySelector('[data-mob-drawer]')!;
    const bar = tpl.content.querySelector('[data-mob-bar]')!;
    sheld.insertBefore(strip, sheld.firstChild);
    sheld.insertBefore(bar, document.getElementById('form_sheld'));
    sheld.appendChild(drawer);
    fillSprites(sheld, DEFAULT_PACK);
    chat.scrollTop = chat.scrollHeight;
  };
  render();

  // Live tab wiring (same interaction the bootstrap installs) for hand-poking the mockup.
  sheld.addEventListener('click', ev => {
    const el = ev.target as HTMLElement;
    const drawer = sheld.querySelector('[data-mob-drawer]')!;
    const setDrawer = (id: DrawerId | null): void => {
      view.activeDrawer = id;
      drawer.classList.toggle('ds-open', !!id);
      const title = drawer.querySelector('[data-mob-title]');
      if (title) title.textContent = id ? { map: 'Map', character: 'Character', inventory: 'Items' }[id] : '';
      sheld.querySelectorAll('[data-mob-tab]').forEach(n => {
        n.classList.toggle('ds-active', n.getAttribute('data-mob-tab') === id);
      });
    };
    const tab = el.closest?.('button[data-mob-tab]');
    if (tab) {
      const id = tab.getAttribute('data-mob-tab') as DrawerId;
      setDrawer(view.activeDrawer === id ? null : id);
      return;
    }
    if (el.closest?.('[data-mob-close]')) setDrawer(null);
  });
}

mount();

// Diagnostic for the headless runs: the geometry the screenshot was taken at.
console.log(
  `[mockup] innerWidth=${window.innerWidth} clientWidth=${document.documentElement.clientWidth} ` +
    `sheld=${document.getElementById('sheld')?.getBoundingClientRect().width} ` +
    `bar=${document.querySelector('[data-mob-bar]')?.getBoundingClientRect().width}`,
);
