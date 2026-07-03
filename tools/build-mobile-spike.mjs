/**
 * build-mobile-spike.mjs — bundle the mobile-shell mounting spike into ONE HTML file.
 *
 *   node tools/build-mobile-spike.mjs   # → dist/mobile-spike.html
 *
 * Open with a scenario hash: #off, #on, #drawer, #cycle, #broken, #wide, #handoff
 * (see tools/mobile-spike-entry.ts). Console lines starting [spike] are the assertions;
 * a FAIL also flips the document title. Run phone scenarios at --window-size=412,915 and
 * #wide / #handoff at --window-size=1400,900.
 */
import esbuild from 'esbuild';
import { mkdirSync, writeFileSync } from 'node:fs';

const OUT = 'dist/mobile-spike.html';

const result = await esbuild.build({
  entryPoints: ['tools/mobile-spike-entry.ts'],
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
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>DungeonState — mobile shell spike</title>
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
console.log(`[build-mobile-spike] wrote ${OUT}`);
