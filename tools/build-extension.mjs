/**
 * build-extension.mjs — bundle DungeonState as a native SillyTavern UI extension
 * (DungeonState-extension-port-spec.md §3).
 *
 *   node tools/build-extension.mjs            # build dist/index.js
 *   node tools/build-extension.mjs --watch    # rebuild on change
 *
 * Differences from build-script.mjs (the Tavern Helper bundle):
 *   - entry is src/extension.ts (the st-extension platform), not the TH platform;
 *   - NO tavern-globals plugin — the extension runs in-page where nothing injects
 *     `_`/`z`/`YAML`, so lodash/zod/yaml/json5 are all bundled. Size is irrelevant:
 *     the file is served by the user's own SillyTavern.
 *   - the output is COMMITTED (ST installs extensions by cloning the repo — there is
 *     no build step on the user's side). Rebuild + commit dist/index.js on release.
 *
 * `manifest.json` at the repo root points ST at dist/index.js.
 */
import esbuild from 'esbuild';
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const OUT = 'dist/index.js';

/** Same build identity scheme as build-script.mjs (see the comment there). */
function versionStamp() {
  const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
  const git = (cmd, fallback) => {
    try {
      return execSync(cmd, { stdio: ['ignore', 'pipe', 'ignore'] })
        .toString()
        .trim();
    } catch {
      return fallback;
    }
  };
  const hash = git('git rev-parse --short HEAD', '');
  const branch = git('git rev-parse --abbrev-ref HEAD', '');
  const isDirty = () => {
    try {
      execSync('git diff --quiet --ignore-cr-at-eol HEAD', { stdio: 'ignore' });
      return false;
    } catch {
      return true;
    }
  };
  const dirty = hash && isDirty() ? '-dirty' : '';
  const rev = hash ? `${branch || 'detached'}@${hash}${dirty}` : 'nogit';
  const built = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
  return `v${pkg.version} ${rev} built ${built}`;
}

const VERSION = versionStamp();

const options = {
  entryPoints: ['src/extension.ts'],
  outfile: OUT,
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: 'es2022',
  legalComments: 'none',
  banner: {
    js:
      `// ======================================================================\n` +
      `// DungeonState extension  ${VERSION}\n` +
      `// generated bundle - edit src/ and rerun \`npm run build:extension\`\n` +
      `// ======================================================================`,
  },
  define: { __DUNGEONSTATE_VERSION__: JSON.stringify(VERSION) },
};

const watch = process.argv.includes('--watch');

if (watch) {
  const ctx = await esbuild.context(options);
  await ctx.watch();
  console.log(`[build-extension] watching… → ${OUT}  (${VERSION})`);
} else {
  await esbuild.build(options);
  console.log(`[build-extension] wrote ${OUT}  (${VERSION})`);
}
