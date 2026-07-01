/**
 * build-mockup.mjs — bundle the M9 Cabinet mockup into ONE self-contained HTML file.
 *
 *   node tools/build-mockup.mjs        # → dist/cabinet-mockup.html (open in any browser)
 *   node tools/build-mockup.mjs --watch
 *
 * Unlike build-script.mjs (which maps lodash/zod/yaml to Tavern Helper globals), the mockup
 * runs in a plain browser page, so everything bundles normally. The bundle is inlined into
 * the HTML so the mockup is a single double-clickable file.
 */
import esbuild from 'esbuild';
import { mkdirSync, writeFileSync } from 'node:fs';

const OUT = 'dist/cabinet-mockup.html';

const options = {
  entryPoints: ['tools/mockup-entry.ts'],
  bundle: true,
  write: false,
  format: 'iife',
  platform: 'browser',
  target: 'es2022',
  legalComments: 'none',
};

function html(js) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>DungeonState — Cabinet mockup (M9)</title>
<style>
  html,body{margin:0;padding:0;height:100%;background:#000}
  #root{height:100vh}
</style>
</head>
<body>
<div id="root" class="ds-cabinet"></div>
<script>
${js}
</script>
</body>
</html>
`;
}

async function buildOnce() {
  const result = await esbuild.build(options);
  mkdirSync('dist', { recursive: true });
  writeFileSync(OUT, html(result.outputFiles[0].text));
  console.log(`[build-mockup] wrote ${OUT}`);
}

if (process.argv.includes('--watch')) {
  const plugin = {
    name: 'emit-html',
    setup(build) {
      build.onEnd(result => {
        if (result.errors.length) return;
        mkdirSync('dist', { recursive: true });
        writeFileSync(OUT, html(result.outputFiles[0].text));
        console.log(`[build-mockup] rebuilt ${OUT}`);
      });
    },
  };
  const ctx = await esbuild.context({ ...options, plugins: [plugin] });
  await ctx.watch();
  console.log(`[build-mockup] watching… → ${OUT}`);
} else {
  await buildOnce();
}
