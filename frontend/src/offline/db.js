import { deleteDB, openDB } from 'idb';

// Câte o bază pentru fiecare cont: pe un telefon folosit de doi inspectori,
// datele și coada unuia nu ajung niciodată la celălalt.
const nameFor = (userId) => `inspectii-${userId}`;

export async function openLocalDb(userId) {
  const db = await openDB(nameFor(userId), 1, {
    upgrade(database) {
      database.createObjectStore('meta');                                          // deviceId, lastSyncAt
      database.createObjectStore('inspections', { keyPath: 'id' });                // ultima variantă de pe server
      database.createObjectStore('templates', { keyPath: 'id' });
      database.createObjectStore('sites', { keyPath: 'id' });
      database.createObjectStore('queue', { keyPath: 'seq', autoIncrement: true }); // operații netrimise, în ordine
      database.createObjectStore('photos', { keyPath: 'id' });                     // { id, inspectionId, mime, bytes }
    },
    // Alt tab vrea să șteargă sau să actualizeze baza: îi facem loc.
    blocking(_current, _blocked, event) { event.target.close(); }
  });

  // deviceId stă lângă coadă: dacă browserul șterge datele, dispar împreună.
  const tx = db.transaction('meta', 'readwrite');
  let deviceId = await tx.store.get('deviceId');
  if (!deviceId) {
    deviceId = crypto.randomUUID();
    await tx.store.put(deviceId, 'deviceId');
  }
  await tx.done;
  return { db, deviceId };
}

export const deleteLocalDb = (userId) => deleteDB(nameFor(userId));
