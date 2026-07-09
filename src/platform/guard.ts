/**
 * platform/guard.ts — the TH/extension coexistence guard (spec §2.3, assessment cons #3).
 *
 * Running the Tavern Helper script build AND the native extension in the same
 * SillyTavern would apply every turn twice (both listen on MESSAGE_RECEIVED against the
 * same chat-scope variables). Whichever bootstrap runs first plants a presence flag on
 * the PAGE window; the second sees it and refuses with a console note.
 *
 * Realm detail this depends on: the extension runs in-page (its `window.parent` IS the
 * page window), while TH scripts run in same-origin iframes (their `window.parent` is
 * also the page window) — so `parent ?? self` names the one shared window from both
 * sides. Extensions load at app init, before TH boots any script iframe, so in the
 * transition setup (both installed) the extension wins and the stale TH paste refuses.
 */

const FLAG = '__DUNGEONSTATE_ACTIVE__';

/** The shared page window from either realm (in-page: parent === window). */
function pageWindow(): any {
  const g = globalThis as any;
  return g.parent ?? g;
}

/**
 * Claim the page for `owner` (e.g. `extension v0.2.0 …`). Returns the current owner's
 * label when someone else already holds it — the caller must then refuse to boot.
 */
export function claimPage(owner: string): string | undefined {
  try {
    const page = pageWindow();
    const holder = page[FLAG];
    if (typeof holder === 'string' && holder.length > 0) return holder;
    page[FLAG] = owner;
    return undefined;
  } catch {
    return undefined; // cross-origin/sandbox oddity: fail open, exactly like pre-guard builds
  }
}
