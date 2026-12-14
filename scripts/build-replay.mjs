// Builds the proof strip Custom UI: static/replay/src -> static/replay/build (deployed) and,
// with --preview, static/replay/preview (same UI on fixture data, @forge/bridge faked; not deployed).
import { build } from 'esbuild';
import { cpSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
// --app spec builds the Sworn spec macro (static/spec) the same way.
const appName = process.argv.includes('--app') ? process.argv[process.argv.indexOf('--app') + 1] : 'replay';
const src = join(root, `static/${appName}/src`);
const preview = process.argv.includes('--preview');
const out = join(root, `static/${appName}/${preview ? 'preview' : 'build'}`);

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
cpSync(join(src, 'index.html'), join(out, 'index.html'));
cpSync(join(src, 'style.css'), join(out, 'style.css'));
await build({
  entryPoints: [join(src, 'main.js')],
  bundle: true, format: 'iife', target: 'es2020', minify: !preview,
  outfile: join(out, 'main.js'),
  ...(preview ? { alias: { '@forge/bridge': join(root, `static/${appName}/dev/fake-bridge.js`) } } : {}),
  logLevel: 'warning',
});
console.log(`built ${out}`);
