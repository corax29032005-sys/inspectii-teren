import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

// După build scrie dist/sw.js: ia src/sw.js și completează lista fișierelor aplicației
// și o versiune calculată din conținutul lor. Alt conținut înseamnă alt cache.
function serviceWorker() {
  return {
    name: 'service-worker',
    apply: 'build',
    closeBundle() {
      const files = fs.readdirSync('dist', { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile() && entry.name !== 'sw.js')
        .map((entry) => path.join(entry.parentPath, entry.name)).sort();
      const hash = createHash('sha256');
      for (const file of files) hash.update(file).update(fs.readFileSync(file));
      const urls = files.map((file) => `/${path.relative('dist', file).split(path.sep).join('/')}`.replace(/^\/index\.html$/, '/'));
      fs.writeFileSync('dist/sw.js', fs.readFileSync('src/sw.js', 'utf8')
        .replace("'__VERSION__'", JSON.stringify(hash.digest('hex').slice(0, 12)))
        .replace("'__FILES__'", JSON.stringify(urls)));
    }
  };
}

export default defineConfig({
  plugins: [react(), serviceWorker()],
  // În dezvoltare, /api merge la backend, deci browserul vede o singură origine, ca în producție.
  server: { port: 5173, strictPort: true, proxy: { '/api': 'http://localhost:3000' } },
  build: { chunkSizeWarningLimit: 700 },
  test: {
    include: ['tests/**/*.test.js'],
    setupFiles: ['tests/setup.js'],
    testTimeout: 15000,
    coverage: { include: ['src/offline/{operations,db,engine,journal}.js', 'src/api/client.js'], reporter: ['text', 'json-summary'] }
  }
});
