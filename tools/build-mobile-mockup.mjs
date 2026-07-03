/**
 * build-mobile-mockup.mjs — bundle the mobile-shell mockup into ONE self-contained HTML file.
 *
 *   node tools/build-mobile-mockup.mjs   # → dist/mobile-mockup.html
 *
 * Open at a phone viewport (or headless-screenshot at --window-size=412,915) with a state
 * hash: #rest, #map, #character, #inventory, #dark. The page fakes ST's #sheld column
 * (chat + input) sized like the mobile app; the shell regions come from the REAL
 * `renderMobileShell`.
 */
import esbuild from 'esbuild';
import { mkdirSync, writeFileSync } from 'node:fs';

const OUT = 'dist/mobile-mockup.html';

const result = await esbuild.build({
  entryPoints: ['tools/mobile-mockup-entry.ts'],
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
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>DungeonState — mobile shell mockup</title>
<style>
  html,body{margin:0;padding:0;height:100%;background:#000}
  /* A fake ST mobile chrome: top bar + the #sheld flex column (chat + input). */
  #top-bar{position:fixed;top:0;left:0;right:0;height:36px;background:#111;z-index:3000;
    display:flex;align-items:center;padding:0 12px;font-size:13px;color:#888;
    font-family:sans-serif}
  #sheld{position:absolute;left:0;top:37px;width:100vw;height:calc(100% - 38px);
    display:flex;flex-direction:column;background:#15171c}
  #chat{flex-grow:1;overflow-y:auto;padding:10px;min-height:0}
  #form_sheld{flex:0 0 auto;display:flex;gap:6px;padding:6px;background:#101218;
    border-top:1px solid #333}
  #send_textarea{flex:1;background:#222;color:#ddd;border:1px solid #555;padding:10px;
    font-size:16px;font-family:monospace}
  #send_but{cursor:pointer;padding:10px 14px;background:#333;border-radius:4px;color:#ddd;
    font-family:sans-serif}
</style>
</head>
<body>
<div id="top-bar">SillyTavern (fake, phone) — mobile shell mockup</div>
<div id="sheld">
  <div id="chat"></div>
  <div id="form_sheld">
    <textarea id="send_textarea" rows="1" placeholder="Type a message..."></textarea>
    <div id="send_but">&#10148;</div>
  </div>
</div>
<script>
${result.outputFiles[0].text}
</script>
</body>
</html>
`;

mkdirSync('dist', { recursive: true });
writeFileSync(OUT, html);
console.log(`[build-mobile-mockup] wrote ${OUT}`);
