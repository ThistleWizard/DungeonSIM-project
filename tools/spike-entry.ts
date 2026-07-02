/**
 * spike-entry.ts — the Phase-B REHOMING SPIKE (M9 spec step 0, done headlessly).
 * Builds a fake-but-faithful SillyTavern DOM (`#sheld` > `#chat` + `#form_sheld`, with
 * ST's absolute-positioning habits), then drives the REAL `bootstrapCabinet` through the
 * scenario named in the URL hash and screams the verdict to the console:
 *
 *   #off    — bootstrap only. Cabinet must NOT engage (default OFF); fake ST untouched.
 *   #on     — toggle once. #sheld + #form_sheld must land in the shell's slots.
 *   #cycle  — toggle on then off. The DOM must be restored EXACTLY (parents + order).
 *   #broken — #sheld renamed before toggle. Engage must refuse; chat must stay usable.
 *
 * Run `npm run build:spike`, open dist/cabinet-spike.html#on (or let the headless-Chrome
 * screenshot runs do it). Console lines starting [spike] are the assertions.
 */
import { bootstrapCabinet } from '../src/cabinet.js';
import { makeStore } from '../src/store.js';
import { resolveSprites } from '../src/sprites.js';
import { DEFAULT_PACK } from '../src/pack.js';
import { ROOT_KEY } from '../src/schema.js';
import { fixture } from './fixture.js';

// ---------- a minimal fake ST: same ids, same positioning habits ----------

const FAKE_ST_CSS = `
  body{margin:0;background:#1a1a2e;font-family:sans-serif;color:#ddd}
  #top-bar{position:fixed;top:0;left:0;right:0;height:36px;background:#111;z-index:3000;
    display:flex;align-items:center;padding:0 12px;font-size:13px}
  #sheld{position:absolute;left:25vw;top:37px;width:50vw;height:calc(100vh - 38px);
    display:flex;flex-direction:column;z-index:30;background:rgba(0,0,0,.3)}
  #chat{flex-grow:1;overflow-y:scroll;display:flex;flex-direction:column;padding:10px;
    max-height:calc(100vh - 38px - 60px)}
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
    <div id="top-bar">SillyTavern (fake) — spike harness</div>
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

/** Snapshot the structural facts we promise to restore. */
function snapshot() {
  const sheld = document.getElementById('sheld');
  const form = document.getElementById('form_sheld');
  return {
    sheldParent: sheld?.parentElement?.id || sheld?.parentElement?.tagName || 'MISSING',
    formParent: form?.parentElement?.id || 'MISSING',
    sheldIndex: sheld ? Array.from(sheld.parentElement?.children ?? []).indexOf(sheld) : -1,
    chatMes: document.querySelectorAll('#chat .mes').length,
  };
}

// ---------- scenario driver ----------

function main(): void {
  const scenario = (location.hash || '#off').slice(1);
  buildFakeST();
  const before = snapshot();

  if (scenario === 'broken') document.getElementById('sheld')!.id = 'sheld_gone';

  const vars: Record<string, any> = { [ROOT_KEY]: resolveSprites(fixture(), DEFAULT_PACK) };
  const store = makeStore(
    () => vars,
    v => Object.assign(vars, v),
  );
  const handle = bootstrapCabinet(store, DEFAULT_PACK, m => console.warn(m));
  if (!handle) {
    report('bootstrap returned a handle', false);
    return;
  }
  report('default OFF after bootstrap', !handle.isEngaged());

  const inSlot = (id: string, slot: string): boolean =>
    !!document.getElementById(id)?.closest(`[data-cabinet-${slot}-slot]`);

  if (scenario === 'on' || scenario === 'cycle') {
    handle.toggle();
    report('engaged after toggle', handle.isEngaged());
    report('#sheld rehomed into the chat slot', inSlot('sheld', 'chat'));
    report('#form_sheld rehomed into the input row', inSlot('form_sheld', 'input'));
    report('chat messages intact after the move', document.querySelectorAll('#chat .mes').length === before.chatMes);
    report('body flagged ds-cabinet-on', document.body.classList.contains('ds-cabinet-on'));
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
    report('no marker comments left behind', !document.body.innerHTML.includes('ds-cabinet-home'));
  }

  if (scenario === 'broken') {
    handle.toggle(); // must refuse (missing #sheld) and leave the chat alone
    report('refused to engage without #sheld', !handle.isEngaged());
    report('chat untouched by the refusal', document.querySelectorAll('#chat .mes').length === before.chatMes);
    document.getElementById('sheld_gone')!.id = 'sheld'; // undo for visual sanity
  }

  console.log(`[spike] scenario=${scenario} done`);
}

main();
