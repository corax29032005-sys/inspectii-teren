import fs from 'node:fs';
import path from 'node:path';
import { Sequelize, Transaction } from 'sequelize';
import { defineModels } from './models.js';

export async function openDatabase(file, { reset = false } = {}) {
  fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
  const sequelize = new Sequelize({ dialect: 'sqlite', storage: file, logging: false });
  // WAL: citirile nu sunt blocate de scrierea în curs.
  await sequelize.query('PRAGMA journal_mode = WAL');
  const models = defineModels(sequelize);
  await sequelize.sync({ force: reset });

  // SQLite acceptă o singură scriere la un moment dat. Le punem la coadă în proces,
  // ca să nu apară SQLITE_BUSY, și deschidem tranzacția cu IMMEDIATE, ca citirile
  // din tranzacție să fie făcute deja sub blocajul de scriere.
  let tail = Promise.resolve();
  const write = (work) => {
    const run = tail.then(() => sequelize.transaction({ type: Transaction.TYPES.IMMEDIATE }, work));
    tail = run.catch(() => {});
    return run;
  };

  return {
    sequelize,
    ...models,
    write,
    close: async () => {
      await tail;
      await sequelize.close();
    }
  };
}
