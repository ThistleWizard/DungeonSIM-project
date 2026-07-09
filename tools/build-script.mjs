/**
 * build-script.mjs — bundle the DungeonState runtime into ONE file loadable by
 * Tavern Helper's script manager.
 *
 *   node tools/build-script.mjs            # build dist/dungeonstate.js
 *   node tools/build-script.mjs --watch    # rebuild on change
 *
 * Tavern Helper runs a user script inside an iframe and injects several libraries as
 * GLOBALS (see JS-Slash-Runner .../src/iframe/predefine.js): `_` (lodash), `z` (zod),
 * `YAML`, `$`, `toastr`, plus the TavernHelper bound functions. So we must NOT bundle
 * those — we resolve their bare specifiers to tiny virtual modules that re-export the
 * global. `json5` is NOT provided as a global, so it is bundled normally.
 *
 * Output is a single self-contained ES module (the iframe loads scripts as
 * `<script type="module">`), with no residual `import ... from "lodash"` etc.
 */
import esbuild from 'esbuild';
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const OUT = 'dist/dungeonstate.js';

/**
 * A human- and machine-checkable build identity, stamped into the bundle's top banner AND
 * injected as `__DUNGEONSTATE_VERSION__` so the runtime logs it on init. This is how you
 * confirm WHICH build is loaded in SillyTavern — open the file's first line, or read the
 * console line on chat load. Example:
 *   v0.1.0 m9-cabinet@f33218f built 2026-07-02T18:40:00Z
 * The git bits are best-effort (a copy with no .git degrades to `nogit`); `-dirty` means
 * TRACKED source changed since the last commit (untracked files are ignored, so the vendored
 * tooling never flags it). Bump the semver in package.json whenever you want a coarser label.
 */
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
  // `-dirty` = uncommitted TRACKED content changed vs HEAD. Uses `git diff` (real content
  // comparison, exit code) NOT `git status --porcelain` — on Windows the latter false-flags
  // every file from CRLF/LF stat-cache churn even when content is identical. `--quiet` exits
  // non-zero (→ throws) when a genuine diff exists; `--ignore-cr-at-eol` ignores pure
  // line-ending differences so only real edits trip the flag.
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

/** Map global-backed packages to virtual modules that re-export the injected global. */
const GLOBAL_MODULES = {
  lodash: 'export default globalThis._;',
  zod: 'export const z = globalThis.z; export default globalThis.z;',
  yaml: 'export default globalThis.YAML;',
};

const globalsPlugin = {
  name: 'tavern-globals',
  setup(build) {
    const filter = new RegExp(`^(${Object.keys(GLOBAL_MODULES).join('|')})$`);
    build.onResolve({ filter }, args => ({ path: args.path, namespace: 'tavern-global' }));
    build.onLoad({ filter: /.*/, namespace: 'tavern-global' }, args => ({
      contents: GLOBAL_MODULES[args.path],
      loader: 'js',
    }));
  },
};

const options = {
  // The TH platform entry (bootstrap moved out of runtime.ts by the extension port).
  entryPoints: ['src/platform/tavern-helper.ts'],
  outfile: OUT,
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: 'es2022',
  legalComments: 'none',
  banner: {
    js:
      `// ======================================================================\n` +
      `// DungeonState  ${VERSION}\n` +
      `// generated bundle - edit src/ and rerun \`npm run build:script\`\n` +
      `// ======================================================================`,
  },
  // Runtime reads this to log its own identity on init (see src/runtime.ts VERSION).
  define: { __DUNGEONSTATE_VERSION__: JSON.stringify(VERSION) },
  plugins: [globalsPlugin],
};

const watch = process.argv.includes('--watch');

if (watch) {
  const ctx = await esbuild.context(options);
  await ctx.watch();
  console.log(`[build-script] watching… → ${OUT}  (${VERSION})`);
} else {
  await esbuild.build(options);
  console.log(`[build-script] wrote ${OUT}  (${VERSION})`);
}
