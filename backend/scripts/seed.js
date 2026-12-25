// Șterge baza și o umple cu date sintetice.
//   npm run seed                  40 de inspecții
//   npm run seed -- --count=500
import fs from 'node:fs';
import { openDatabase } from '../src/db/index.js';
import { SEED_PASSWORD, seed } from './seed-data.js';

if (fs.existsSync('.env')) process.loadEnvFile('.env');
const count = Number(process.argv.find((a) => a.startsWith('--count='))?.split('=')[1] ?? 40);
const db = await openDatabase(process.env.DB_FILE || './data/inspectii.sqlite', { reset: true });
await seed(db, { count });
await db.close();
console.log(`Am creat ${count} inspecții.`);
console.log(`Conturi: manager1@exemplu.ro, inspector1@exemplu.ro ... inspector5@exemplu.ro. Parola: ${SEED_PASSWORD}`);
