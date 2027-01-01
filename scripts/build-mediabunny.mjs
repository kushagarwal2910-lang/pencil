#!/usr/bin/env node
// Tree-shakes mediabunny into a compact IIFE vendor bundle for single-file lesson.html MP4 export.
import { mkdirSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { build } from 'esbuild';

const root = resolve(import.meta.dirname, '..');
const out = resolve(root, 'player/vendor/mediabunny.min.js');
mkdirSync(dirname(out), { recursive: true });

await build({
  stdin: {
    contents: `export { Output, Mp4OutputFormat, BufferTarget, CanvasSource, AudioBufferSource, QUALITY_HIGH } from 'mediabunny';`,
    resolveDir: root,
    loader: 'js',
  },
  bundle: true,
  minify: true,
  format: 'iife',
  globalName: '__PencilMediabunny',
  outfile: out,
  target: 'es2022',
  legalComments: 'none',
});

console.log(`Built ${out} (${(statSync(out).size / 1024).toFixed(1)} KB)`);
