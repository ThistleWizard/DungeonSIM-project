/**
 * platform/shells.ts — the shell wiring both platforms share (spec §2.1).
 *
 * Everything user-facing that hangs OFF the runtime: the view slash commands, the M8
 * display panel, and the adaptive Cabinet/mobile shell pair behind their shared
 * width-banded wish. Kept in one place so the two bootstraps (Tavern Helper script,
 * native ST extension) cannot drift apart in what they mount — each passes only its
 * platform's ButtonHost.
 */
import type { ButtonHost } from '../buttons.js';
import { bootstrapCabinet } from '../cabinet.js';
import { bootstrapCommands } from '../commands.js';
import { bootstrapDisplay } from '../display.js';
import { bootstrapMobile, createShellWish } from '../mobile.js';
import { dawnlikeCharacterPack } from '../packs/dawnlike.js';
import type { Runtime } from '../runtime.js';
import type { VariableStore } from '../store.js';

export function wireShells(
  runtime: Runtime,
  store: VariableStore,
  warn: (msg: string) => void,
  buttons?: ButtonHost,
): void {
  // M6+: register the player-facing view commands (/map, /character, /inventory, /dungeon-debug).
  bootstrapCommands(store, warn);
  // M8: mount the live Gold Box display panel and refresh it on every state change/rewind.
  // M7: the panel's viewport fills its sprite slot from the same pack the runtime locks against.
  const display = bootstrapDisplay(store, dawnlikeCharacterPack, warn, buttons);
  if (display) runtime.onRefresh(display.refresh);
  // M9 + mobile shell: ONE adaptive shell behind one shared sticky wish, width-banded —
  // the Cabinet serves ≥1024px, the mobile drawer shell serves below it, so crossing the
  // breakpoint swaps mounts instead of dropping to plain chat. Both take the display
  // handle for mutual exclusion and ride the same refresh bus as everything else.
  const wish = createShellWish((globalThis as any).localStorage);
  const cabinet = bootstrapCabinet(store, dawnlikeCharacterPack, warn, display, wish, buttons);
  if (cabinet) runtime.onRefresh(cabinet.refresh);
  const mobile = bootstrapMobile(store, dawnlikeCharacterPack, warn, display, wish, buttons);
  if (mobile) runtime.onRefresh(mobile.refresh);
}
