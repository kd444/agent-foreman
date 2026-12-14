// Builds the proof strip Custom UI: static/polygraph/src -> static/polygraph/build (deployed) and,
// with --preview, static/polygraph/preview (same UI on fixture data, @forge/bridge faked; not deployed).
import { build } from 'esbuild';
import { cpSync, mkdirSync, rmSync, copyFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, 'static/polygraph/src');
const preview = process.argv.includes('--preview');
const out = join(root, preview ? 'static/polygraph/preview' : 'static/polygraph/build');
const fonts = {
  'stencil-800.woff2': '@fontsource/big-shoulders-stencil-display/files/big-shoulders-stencil-display-latin-800-normal.woff2',
  'stencil-600.woff2': '@fontsource/big-shoulders-stencil-display/files/big-shoulders-stencil-display-latin-600-normal.woff2',
  'plex-mono-400.woff2': '@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-400-normal.woff2',
  'plex-mono-500.woff2': '@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-500-normal.woff2',
};

rmSync(out, { recursive: true, force: true });
mkdirSync(join(out, 'fonts'), { recursive: true });
for (const [name, from] of Object.entries(fonts)) copyFileSync(join(root, 'node_modules', from), join(out, 'fonts', name));
cpSync(join(src, 'index.html'), join(out, 'index.html'));
cpSync(join(src, 'style.css'), join(out, 'style.css'));
await build({
  entryPoints: [join(src, 'main.js')],
  bundle: true, format: 'iife', target: 'es2020', minify: !preview,
  outfile: join(out, 'main.js'),
  ...(preview ? { alias: { '@forge/bridge': join(root, 'static/polygraph/dev/fake-bridge.js') } } : {}),
  logLevel: 'warning',
});
console.log(`built ${out}`);
