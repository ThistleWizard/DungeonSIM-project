/**
 * style.test.ts — the shared Gold Box chrome. Small on purpose: the renderers that use it
 * have their own tests; what's guarded here is the one way panel() has actually broken.
 */
import { describe, expect, it } from 'vitest';
import { FONT_FAMILY, MOBILE_TRACK_CSS, panel } from '../src/style.js';

describe('panel chrome', () => {
  // Regression: the restyle shipped FONT_FAMILY as `"Silkscreen", monospace` — and a double
  // quote interpolated into an inline `style="…"` attribute TERMINATES the attribute,
  // silently stripping every declaration after it. Every panel() frame lost its background,
  // border, display:flex and overflow:hidden (found by the M9 mockup screenshot; invisible
  // in ST until the restyle was live-checked). Font names in inline styles must be
  // single-quoted.
  it('FONT_FAMILY contains no double quotes (inline style attribute safety)', () => {
    expect(FONT_FAMILY).not.toContain('"');
  });

  it('the frame style attribute survives intact from font-family through overflow:hidden', () => {
    expect(panel('Test', 'body')).toMatch(/style="[^"]*font-family:[^"]*overflow:hidden[^"]*"/);
  });

  it('escapes the title', () => {
    expect(panel('<x>', 'body')).toContain('— &lt;x&gt; —');
  });
});

describe('MOBILE_TRACK_CSS (the mobile readability/touch/safe-area track)', () => {
  it('is additive and scoped to the shell (never leaks into desktop chrome)', () => {
    expect(MOBILE_TRACK_CSS.length).toBeGreaterThan(0);
    // Every rule targets a .ds-mob… class — nothing bare that could restyle ST or the panels.
    for (const sel of MOBILE_TRACK_CSS.replace(/\/\*[\s\S]*?\*\//g, '').split('}')) {
      const s = sel.trim();
      if (!s) continue;
      expect(s.slice(0, 7)).toBe('.ds-mob');
    }
  });

  it('enforces >=44px tap targets and kills the double-tap-zoom delay', () => {
    expect(MOBILE_TRACK_CSS).toContain('min-height:44px');
    expect(MOBILE_TRACK_CSS).toContain('touch-action:manipulation');
  });

  it('carries the safe-area insets (with 0px fallbacks)', () => {
    expect(MOBILE_TRACK_CSS).toContain('env(safe-area-inset-bottom,0px)');
    expect(MOBILE_TRACK_CSS).toContain('env(safe-area-inset-left,0px)');
  });

  it('applies the legibility floor over the renderers inline sizes (legibility wins at 6")', () => {
    expect(MOBILE_TRACK_CSS).toContain('[style*="font-size:10px"]');
    expect(MOBILE_TRACK_CSS).toContain('[style*="font-size:11px"]');
    expect(MOBILE_TRACK_CSS).toContain('!important');
  });

  it('contains no double-quoted font names (inline/attribute safety, the restyle lesson)', () => {
    expect(MOBILE_TRACK_CSS).not.toContain('"Silkscreen');
  });
});
