/**
 * mobile-spike-entry.ts — the MOBILE SHELL mounting spike (headless verification, the M9
 * spike's pattern at a phone viewport). Builds the same fake-but-faithful SillyTavern DOM
 * (`#sheld` > `#chat` + `#form_sheld`) and drives the REAL `bootstrapMobile` (and, in
 * #handoff, the REAL `bootstrapCabinet` on the same shared wish) through the scenario named
 * in the URL hash. Console lines starting [spike] are the assertions; any FAIL also flips
 * document.title.
 *
 *   #off     — bootstrap only. Shell must NOT engage (default OFF); fake ST untouched.
 *   #on      — toggle once. Strip + bar land IN-FLOW inside #sheld; chat intact and laid
 *              out (nonzero height, drawer closed) — chat never covered at rest.
 *   #drawer  — toggle + tab tap. Drawer opens over the chat region only (chat DOM + input
 *              untouched beneath); re-tap closes; ✕ closes.
 *   #cycle   — toggle on then off. The DOM must be restored EXACTLY (parents + order).
 *   #broken  — #sheld renamed before toggle. Engage must refuse; chat must stay usable.
 *   #wide    — innerWidth forced to 1400. The mobile shell must refuse its band.
 *   #handoff — BOTH shells on one shared wish. Wide ⇒ cabinet engaged, mobile not; force
 *              narrow + resize ⇒ cabinet disengages AND the mobile shell engages (the
 *              reconciler-reframe money assert); widen ⇒ swaps back.
 *
 * Run `npm run build:mobile-spike`, open dist/mobile-spike.html#on (or let the headless
 * Chrome runs do it at --window-size=412,915 / 1400,900).
 */
import { bootstrapMobile, createShellWish } from '../src/mobile.js';
import { bootstrapCabinet } from '../src/cabinet.js';
import { makeStore } from '../src/store.js';
import { resolveSprites } from '../src/sprites.js';
import { DEFAULT_PACK } from '../src/pack.js';
import { ROOT_KEY } from '../src/schema.js';
import { fixture } from './fixture.js';

// ---------- a minimal fake ST: same ids, same positioning habits (M9 spike's) ----------

const FAKE_ST_CSS = `
  body{margin:0;background:#1a1a2e;font-family:sans-serif;color:#ddd}
  #top-bar{position:fixed;top:0;left:0;right:0;height:36px;background:#111;z-index:3000;
    display:flex;align-items:center;padding:0 12px;font-size:13px}
  #sheld{position:absolute;left:0;top:37px;width:100vw;height:calc(100vh - 38px);
    display:flex;flex-direction:column;z-index:30;background:rgba(0,0,0,.3)}
  #chat{flex-grow:1;overflow-y:scroll;display:flex;flex-direction:column;padding:10px;
    min-height:0}
  .mes{padding:8px;margin:4px 0;background:rgba(255,255,255,.05);border-radius:4px;font-size:14px}
  .mes .name{color:#c8a84a;font-weight:bold;margin-right:6px}
  #form_sheld{width:100%;margin:1px auto 0 auto;display:flex;gap:6px;padding:6px}
  #send_textarea{flex:1;background:#222;color:#ddd;border:1px solid #555;padding:6px}
  #send_but{cursor:pointer;padding:6px 10px;background:#333;border-radius:4px}
`;

function buildFakeST(): void {
  const style = document.createElement('style');
  style.textContent = FAKE_ST_CSS;
  document.head.appendChild(style);
  document.body.innerHTML = `
    <div id="top-bar">SillyTavern (fake) — mobile spike harness</div>
    <div id="sheld">
      <div id="chat">
        <div class="mes"><span class="name">You:</span>push through the broken door</div>
        <div class="mes"><span class="name">DungeonSIM:</span>Torchlight spills into a long vaulted
          chamber... A goblin comes off the altar steps shrieking, knife low.</div>
        <div class="mes"><span class="name">You:</span>meet it — mace to the ribs</div>
        <div class="mes"><span class="name">DungeonSIM:</span>The mace comes around flat and hard and
          the skirmisher folds sideways with a wet crack. It is bleeding badly.</div>
      </div>
      <div id="form_sheld">
        <textarea id="send_textarea" placeholder="Type a message..."></textarea>
        <div id="send_but">➤</div>
      </div>
    </div>`;
}

// ---------- assertions ----------

function report(label: string, ok: boolean, detail = ''): void {
  console.log(`[spike] ${ok ? 'PASS' : 'FAIL'} ${label}${detail ? ` — ${detail}` : ''}`);
  if (!ok) document.title = `SPIKE FAIL: ${label}`;
}

/** Snapshot the structural facts we promise to restore (ST's nodes; ours must vanish). */
function snapshot() {
  const sheld = document.getElementById('sheld');
  const form = document.getElementById('form_sheld');
  const chat = document.getElementById('chat');
  return {
    sheldChildIds: sheld ? Array.from(sheld.children).map(c => c.id || c.tagName) : [],
    formParent: form?.parentElement?.id || 'MISSING',
    chatParent: chat?.parentElement?.id || 'MISSING',
    chatMes: document.querySelectorAll('#chat .mes').length,
    viewportMeta: (document.querySelector('meta[name="viewport"]') as HTMLMetaElement | null)?.content ?? null,
  };
}

/** Force window.innerWidth (Chrome allows redefining it) and fire resize. */
function forceWidth(px: number): void {
  Object.defineProperty(window, 'innerWidth', { value: px, configurable: true, writable: true });
  window.dispatchEvent(new Event('resize'));
}

// ---------- scenario driver ----------

function main(): void {
  const scenario = (location.hash || '#off').slice(1);
  buildFakeST();
  const before = snapshot();

  if (scenario === 'broken') document.getElementById('sheld')!.id = 'sheld_gone';
  if (scenario === 'wide') forceWidth(1400);

  const vars: Record<string, any> = { [ROOT_KEY]: resolveSprites(fixture(), DEFAULT_PACK) };
  const store = makeStore(
    () => vars,
    v => Object.assign(vars, v),
  );
  const warn = (m: string): void => console.warn(m);

  // ---- #handoff: the adaptive-mount swap, both REAL bootstraps on one shared wish ----
  let ls: Storage | undefined;
  try {
    ls = window.localStorage; // file:// pages can deny storage — the wish degrades gracefully
  } catch {
    ls = undefined;
  }

  if (scenario === 'handoff') {
    forceWidth(1400);
    const wish = createShellWish(ls);
    wish.set(false); // clean slate regardless of a previous run's stickiness
    const cabinet = bootstrapCabinet(store, DEFAULT_PACK, warn, undefined, wish);
    const mobile = bootstrapMobile(store, DEFAULT_PACK, warn, undefined, wish);
    if (!cabinet || !mobile) {
      report('both shells bootstrapped', false);
      return;
    }
    report('both default OFF', !cabinet.isEngaged() && !mobile.isEngaged());

    cabinet.toggle(); // one wish: this is "the shell on"
    report('wide: cabinet engaged', cabinet.isEngaged());
    report('wide: mobile stays out of band', !mobile.isEngaged());

    forceWidth(412); // cross the breakpoint with the shell on
    report('narrow: cabinet disengaged', !cabinet.isEngaged());
    report('narrow: MOBILE SHELL MOUNTED INSTEAD (the reconciler reframe)', mobile.isEngaged());
    report(
      'narrow: chat intact through the swap',
      document.querySelectorAll('#chat .mes').length === before.chatMes,
    );

    forceWidth(1400); // and back
    report('re-widened: mobile disengaged', !mobile.isEngaged());
    report('re-widened: cabinet re-engaged', cabinet.isEngaged());

    cabinet.toggle(); // off everywhere
    report('toggled off: both out', !cabinet.isEngaged() && !mobile.isEngaged());
    console.log(`[spike] scenario=${scenario} done`);
    return;
  }

  // ---- the single-mount scenarios ----
  if (scenario !== 'wide') forceWidth(412); // phone band unless the scenario says otherwise
  try {
    ls?.removeItem('ds-shell-on'); // default-OFF must be tested cold
    ls?.removeItem('ds-cabinet-on');
  } catch {
    /* storage denied — already cold */
  }
  const handle = bootstrapMobile(store, DEFAULT_PACK, warn);
  if (!handle) {
    report('bootstrap returned a handle', false);
    return;
  }
  report('default OFF after bootstrap', !handle.isEngaged());
  // (#broken renames #sheld itself, so the untouched-at-rest compare only holds elsewhere.)
  if (scenario !== 'broken') report('fake ST untouched at rest', JSON.stringify(snapshot()) === JSON.stringify(before));

  const ourNodes = (): number =>
    document.querySelectorAll('[data-mob-strip],[data-mob-drawer],[data-mob-bar]').length;

  if (scenario === 'on' || scenario === 'drawer' || scenario === 'cycle') {
    handle.toggle();
    report('engaged after toggle', handle.isEngaged());
    const sheld = document.getElementById('sheld')!;
    const strip = document.querySelector('[data-mob-strip]');
    const bar = document.querySelector('[data-mob-bar]');
    const drawer = document.querySelector('[data-mob-drawer]') as HTMLElement | null;
    report('strip inserted in-flow as #sheld first child', sheld.firstElementChild === strip);
    report(
      'bar inserted in-flow directly above the native input',
      !!bar && bar.nextElementSibling === document.getElementById('form_sheld'),
    );
    report('chat messages intact after the mount', document.querySelectorAll('#chat .mes').length === before.chatMes);
    const chatEl = document.getElementById('chat')!;
    report('chat still laid out (nonzero height — never covered at rest)', chatEl.clientHeight > 100);
    report('drawer exists but is CLOSED at rest', !!drawer && !drawer.classList.contains('ds-open'));
    report(
      'native input still present and usable',
      !!document.getElementById('send_textarea') && !!document.getElementById('send_but'),
    );
  }

  if (scenario === 'drawer') {
    const tab = document.querySelector('button[data-mob-tab="map"]') as HTMLElement;
    tab.click();
    const drawer = document.querySelector('[data-mob-drawer]') as HTMLElement;
    report('tab tap opens the drawer', drawer.classList.contains('ds-open'));
    report('map tile active', !!drawer.querySelector('.ds-mob-tile.ds-active[data-mob-tab="map"]'));
    report('drawer shows the automap', !!drawer.querySelector('.ds-mob-tile.ds-active svg'));
    report(
      'chat DOM untouched beneath the drawer',
      document.querySelectorAll('#chat .mes').length === before.chatMes,
    );
    report('input row still present with the drawer open', !!document.getElementById('form_sheld'));
    tab.click(); // re-tap the active tab = close
    report('re-tapping the active tab closes the drawer', !drawer.classList.contains('ds-open'));
    (document.querySelector('button[data-mob-tab="character"]') as HTMLElement).click();
    report('character drawer opens', !!drawer.querySelector('.ds-mob-tile.ds-active[data-mob-tab="character"]'));
    (document.querySelector('[data-mob-close]') as HTMLElement).click();
    report('the ✕ closes the drawer', !drawer.classList.contains('ds-open'));
  }

  if (scenario === 'cycle') {
    handle.toggle();
    const after = snapshot();
    report('disengaged after second toggle', !handle.isEngaged());
    report(
      'DOM restored exactly',
      JSON.stringify(after) === JSON.stringify(before),
      `${JSON.stringify(before)} → ${JSON.stringify(after)}`,
    );
    report('no shell nodes left behind', ourNodes() === 0);
  }

  if (scenario === 'broken') {
    handle.toggle(); // must refuse (missing #sheld) and leave the chat alone
    report('refused to engage without #sheld', !handle.isEngaged());
    report('chat untouched by the refusal', document.querySelectorAll('#chat .mes').length === before.chatMes);
    report('no shell nodes injected', ourNodes() === 0);
    document.getElementById('sheld_gone')!.id = 'sheld'; // undo for visual sanity
  }

  if (scenario === 'wide') {
    handle.toggle(); // wish on — but we are out of band
    report('refused to engage at desktop width (cabinet territory)', !handle.isEngaged());
    report('no shell nodes injected when out of band', ourNodes() === 0);
  }

  console.log(`[spike] scenario=${scenario} done`);
}

main();
