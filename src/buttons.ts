/**
 * buttons.ts — the one seam the extension port added to the shells (spec §2.2).
 *
 * The shells' only Tavern-Helper-specific need was a named toggle button on the input
 * bar (`replaceScriptButtons`/`appendInexistentScriptButtons` + `eventOnButton` — a
 * TH-only concept with no native ST equivalent). `ButtonHost` abstracts "register a
 * named click target on whatever UI surface this platform owns": the TH platform maps
 * it back onto script buttons (byte-identical behaviour), the ST-extension platform
 * maps it onto wand-menu entries + the settings drawer.
 *
 * Threaded into `bootstrapDisplay/Cabinet/Mobile` like `pack`/`wish`: optional, with a
 * TH-global fallback when absent, so every existing caller (spikes, the TH platform
 * pre-split) behaves exactly as before.
 */

export interface ButtonHost {
  /** Register a named toggle button; the host decides where it lives. Idempotent per name. */
  register(name: string, onClick: () => void): void;
}

/** The Tavern Helper script-button globals (injected into TH script iframes). */
interface TavernButtonGlobals {
  replaceScriptButtons?: (buttons: Array<{ name: string; visible: boolean }>) => void;
  appendInexistentScriptButtons?: (buttons: Array<{ name: string; visible: boolean }>) => void;
  eventOnButton?: (name: string, cb: () => void) => void;
}

/**
 * A ButtonHost over Tavern Helper's script-button API, or undefined when the globals
 * are missing (the callers' historical "not inside Tavern Helper" signal).
 *
 * `replace-first` reproduces the pre-split registration order exactly: the display's
 * button REPLACED the script's button row (clearing stale buttons from older builds),
 * then the cabinet's and mobile shell's were APPENDED (`appendInexistentScriptButtons`,
 * so re-registration can't duplicate). `append` is the fallback the cabinet/mobile
 * shells used when called standalone.
 */
export function tavernButtonHost(
  g: TavernButtonGlobals,
  mode: 'replace-first' | 'append',
): ButtonHost | undefined {
  const { replaceScriptButtons: replace, appendInexistentScriptButtons: append, eventOnButton: onButton } = g;
  if (typeof onButton !== 'function') return undefined;
  const primary = mode === 'replace-first' ? replace : (append ?? replace);
  if (typeof primary !== 'function') return undefined;
  let first = mode === 'replace-first';
  return {
    register(name, onClick): void {
      if (first) {
        primary([{ name, visible: true }]);
        first = false;
      } else {
        (append ?? primary)([{ name, visible: true }]);
      }
      onButton(name, onClick);
    },
  };
}
