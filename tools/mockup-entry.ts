/**
 * mockup-entry.ts — the M9 Cabinet LOOK-ITERATION harness (Phase A, throwaway-grade).
 * Bundled by tools/build-mockup.mjs into a single dist/cabinet-mockup.html you open in a
 * plain browser: a fixture dungeon rendered through the REAL `renderCabinet` + the real
 * sprite pack, with canned narration standing in for ST's chat and a fake `>` input that
 * echoes. Nothing here ships to SillyTavern — Phase B replaces the stand-ins by rehoming
 * `#sheld`/`#form_sheld` into the same slots.
 */
import { renderCabinet, type CabinetOptions } from '../src/cabinet.js';
import { renderFooter } from '../src/footer.js';
import { fillSprites, resolveSprites } from '../src/sprites.js';
import { DEFAULT_PACK } from '../src/pack.js';
import { PALETTE as C, esc, FONT_IMPORT_CSS } from '../src/style.js';
import { fixture } from './fixture.js';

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

const ZOOM_STEP = 1.5;
const ZOOM_MAX = 4;

function mount(): void {
  const d = resolveSprites(fixture(), DEFAULT_PACK); // lock the goblin's sprite exactly as the runtime would
  const root = document.getElementById('root');
  if (!root) return;

  // Same webfonts the real bootstrap injects (Silkscreen chrome / VT323 prose).
  const fontStyle = document.createElement('style');
  fontStyle.textContent = FONT_IMPORT_CSS;
  document.head.appendChild(fontStyle);

  // VIEW state — the driver owns it (the Phase-B bootstrap will do the same).
  const view: CabinetOptions = {};
  let extraChat = ''; // fake-input echoes, so they survive a re-render

  const render = (): void => {
    root.innerHTML = renderCabinet(d, view);
    const chatSlot = root.querySelector('[data-cabinet-chat-slot]');
    if (chatSlot) {
      chatSlot.innerHTML = cannedChat(d) + extraChat;
      chatSlot.scrollTop = chatSlot.scrollHeight;
    }
    fillSprites(root, DEFAULT_PACK);
  };
  render();

  // All wiring is delegated on the persistent root, so it survives re-renders.
  root.addEventListener('click', ev => {
    const el = ev.target as HTMLElement;

    const tab = el.closest<HTMLElement>('.ds-cab-tab[data-cab-tab]');
    if (tab) {
      // Class-swap only (no re-render): keeps scroll positions and is what Phase B does.
      view.activeTab = (tab.dataset.cabTab as CabinetOptions['activeTab']) ?? 'character';
      root.querySelectorAll('.ds-cab-tab[data-cab-tab],.ds-cab-tile').forEach(n => n.classList.remove('ds-active'));
      root.querySelectorAll(`[data-cab-tab="${view.activeTab}"]`).forEach(n => n.classList.add('ds-active'));
      return;
    }

    const zoomBtn = el.closest<HTMLElement>('[data-map-zoom]');
    if (zoomBtn) {
      const mode = zoomBtn.dataset.mapZoom;
      const cur = view.mapZoom ?? 1;
      view.mapZoom =
        mode === 'fit' ? 1 : Math.min(ZOOM_MAX, Math.max(1, mode === 'in' ? cur * ZOOM_STEP : cur / ZOOM_STEP));
      // Live-apply via the CSS var — no re-render, so the scroll/pan position survives.
      root.querySelector<HTMLElement>('.ds-cab-mapwrap')?.style.setProperty('--ds-map-zoom', String(view.mapZoom));
      return;
    }

    if (el.closest('[data-cabinet-exit]')) {
      alert('In SillyTavern this returns you to the normal chat.');
    }
  });

  root.addEventListener('change', ev => {
    const sel = (ev.target as HTMLElement).closest<HTMLSelectElement>('[data-map-depth]');
    if (!sel) return;
    view.mapDepth = Number(sel.value);
    render(); // the map SVG is depth-filtered at render time
  });

  // Fake input: echo the command into the log so typing "feels" right during look iteration.
  root.addEventListener('keydown', ev => {
    const input = (ev.target as HTMLElement).closest<HTMLInputElement>('.ds-cab-fakein');
    if (!input || (ev as KeyboardEvent).key !== 'Enter' || !input.value.trim()) return;
    extraChat += command(input.value.trim()) + prose('<i>(mockup — no narrator here)</i>');
    const chatSlot = root.querySelector('[data-cabinet-chat-slot]');
    if (chatSlot) {
      chatSlot.insertAdjacentHTML(
        'beforeend',
        command(input.value.trim()) + prose('<i>(mockup — no narrator here)</i>'),
      );
      chatSlot.scrollTop = chatSlot.scrollHeight;
    }
    input.value = '';
  });
}

mount();
