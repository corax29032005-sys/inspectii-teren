// Pregătește proiectul: creează .env cu un secret aleator și populează baza de date.
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';

if (!fs.existsSync('.env')) {
  const example = fs.readFileSync('.env.example', 'utf8');
  fs.writeFileSync('.env', example.replace(/^JWT_SECRET=.*$/m, `JWT_SECRET=${randomBytes(32).toString('hex')}`));
  console.log('Am creat .env.');
} else {
  console.log('.env există deja, îl păstrez.');
}
await import('./seed.js');
