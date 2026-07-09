/**
 * extension.ts — the SillyTavern extension entry (`manifest.json` → `dist/index.js`,
 * built by `npm run build:extension`). All the substance lives in
 * platform/st-extension.ts; this file just runs it at load.
 */
import { bootstrapExtension } from './platform/st-extension.js';

bootstrapExtension();
