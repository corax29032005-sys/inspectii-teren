// Un „dispozitiv” de test: motorul real, IndexedDB în memorie și backendul real, pornit pe un port liber.
import { IDBFactory } from 'fake-indexeddb';
import { createApi } from '../src/api/client.js';
import { openLocalDb } from '../src/offline/db.js';
import { createEngine } from '../src/offline/engine.js';
import { createJournal } from '../src/offline/journal.js';

// localStorage în memorie, păstrat împreună cu „discul” dispozitivului.
function memoryStorage() {
  const map = new Map();
  return {
    get length() { return map.size; }, key: (i) => [...map.keys()][i], getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => map.set(k, v), removeItem: (k) => map.delete(k)
  };
}

export async function openDevice(ctx, server, user = 'ana', disk = new IDBFactory()) {
  disk.storage ??= memoryStorage();
  globalThis.indexedDB = disk;
  const { db, deviceId } = await openLocalDb(user);
  const net = { online: true, dropResponse: false, calls: [] };
  const real = createApi({ getToken: () => ctx.tokens[user], deviceId, baseUrl: server.url });
  // Răspuns pierdut: cererea ajunge la server și se procesează, dar clientul primește doar o eroare de rețea.
  const api = Object.fromEntries(Object.keys(real).map((method) => [method, async (...args) => {
    net.calls.push([method, ...args]);
    await net.before?.(method, ...args);
    const result = await real[method](...args);
    if (net.dropResponse) {
      net.dropResponse = false;
      throw Object.assign(new Error('răspuns pierdut'), { status: 0 });
    }
    return result;
  }]));
  const engine = createEngine({ db, api, journal: createJournal(user, disk.storage), isOnline: () => net.online, autoSync: false });
  await engine.refresh();
  await engine.recover();
  return {
    engine, net, db, disk, deviceId,
    get: (id) => engine.getState().inspections.find((i) => i.id === id),
    queue: () => engine.getState().queue,
    answer: (id, item, value, note = '') => engine.saveDraft(id, { answers: [{ itemId: item.id, value, note }] }),
    // Reîncărcarea paginii: motorul și conexiunea dispar, rămâne doar ce e pe disc.
    async reload() { await engine.stop(); return openDevice(ctx, server, user, disk); }
  };
}
