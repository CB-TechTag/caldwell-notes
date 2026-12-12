import { defineConfig } from 'vite';
import { readFileSync, writeFileSync, readdirSync, statSync, unlinkSync } from 'node:fs';
import { join, relative } from 'node:path';
import { createHash } from 'node:crypto';

const OUT = 'app'; // durable folder name (not dist/build, which can be wiped on box updates)
const isolation = { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'credentialless' };

function walk(dir) {
  return readdirSync(dir).flatMap((f) => { const p = join(dir, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
}

function caldwellServiceWorker() {
  return {
    name: 'caldwell-sw',
    apply: 'build',
    closeBundle() {
      const root = new URL('./' + OUT + '/', import.meta.url).pathname;
      // The bundler's own copy of the 21 MB ORT .wasm is unused (the app ships ort/*.wasm.gz and passes wasmBinary), so drop it.
      for (const f of readdirSync(join(root, 'assets'))) if (f.endsWith('.wasm')) unlinkSync(join(root, 'assets', f));
      const files = walk(root).map((p) => relative(root, p).split('\\').join('/'))
        .filter((f) => !f.endsWith('.map') && f !== 'sw.js' && !(f.startsWith('assets/') && f.endsWith('.wasm')));
      const hash = createHash('sha256');
      for (const f of files.sort()) hash.update(f).update(readFileSync(join(root, f)));
      const precache = ['./', ...files.map((f) => './' + f)];
      const tpl = readFileSync(new URL('./sw-template.js', import.meta.url), 'utf8');
      writeFileSync(join(root, 'sw.js'), tpl.replace('__VERSION__', hash.digest('hex').slice(0, 12)).replace('__PRECACHE__', JSON.stringify(precache, null, 0)));
      console.log('[caldwell-sw] precache entries: ' + precache.length);
    },
  };
}

export default defineConfig({
  base: './',
  build: { outDir: OUT, emptyOutDir: true, target: 'es2022', chunkSizeWarningLimit: 2000, sourcemap: false },
  worker: { format: 'es' },
  optimizeDeps: { exclude: ['@huggingface/transformers'] },
  server: { headers: isolation },
  preview: { headers: isolation, port: 4173 },
  plugins: [caldwellServiceWorker()],
});
