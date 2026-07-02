/**
 * build-spike.mjs — bundle the Phase-B rehoming spike into ONE self-contained HTML file.
 *
 *   node tools/build-spike.mjs   # → dist/cabinet-spike.html
 *
 * Open with a scenario hash: #off, #on, #cycle, #broken (see tools/spike-entry.ts).
 * Console lines starting [spike] are the assertions.
 */
import esbuild from 'esbuild';
import { mkdirSync, writeFileSync } from 'node:fs';

const OUT = 'dist/cabinet-spike.html';

const result = await esbuild.build({
  entryPoints: ['tools/spike-entry.ts'],
  bundle: true,
  write: false,
  format: 'iife',
  platform: 'browser',
  target: 'es2022',
  legalComments: 'none',
});

const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>DungeonState — Cabinet rehoming spike (M9 Phase B)</title>
</head>
<body>
<script>
${result.outputFiles[0].text}
</script>
</body>
</html>
`;

mkdirSync('dist', { recursive: true });
writeFileSync(OUT, html);
console.log(`[build-spike] wrote ${OUT}`);
