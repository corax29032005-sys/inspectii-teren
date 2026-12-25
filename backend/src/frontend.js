import fs from 'node:fs';
import path from 'node:path';
import express, { Router } from 'express';

// Servește interfața construită (frontend/dist), ca aplicația să aibă o singură origine în producție.
export function frontend(dir) {
  const root = path.resolve(dir);
  const index = path.join(root, 'index.html');
  const router = Router();
  router.use(express.static(root, {
    index: false,
    // Fișierele din assets/ au hash în nume, deci nu se schimbă niciodată. Restul (sw.js!) se verifică mereu.
    setHeaders: (res, file) => res.set('Cache-Control',
      path.dirname(file).endsWith(`${path.sep}assets`) ? 'public, max-age=31536000, immutable' : 'no-cache')
  }));
  // Adresele aplicației (/inspectii/123) sunt rezolvate în browser. Un fișier lipsă rămâne 404.
  router.get('/{*path}', (req, res, next) => {
    if (req.path.startsWith('/api') || path.extname(req.path) || !fs.existsSync(index)) return next();
    return res.set('Cache-Control', 'no-cache').sendFile(index);
  });
  return router;
}
