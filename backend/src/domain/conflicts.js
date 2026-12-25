// Politica de conflicte (ADR 0001):
//  - fiecare modificare trimite baseVersion = ultima versiune de pe server văzută de client;
//  - modificările făcute între timp de ALT dispozitiv pe ALTE câmpuri se îmbină automat;
//  - același câmp cu valori diferite => conflict, iar operația nu se aplică deloc;
//  - modificările anterioare ale aceluiași dispozitiv nu sunt conflicte (coada lui e ordonată).

export function foreignChanges(events, { baseVersion, actorId, deviceId }) {
  const changes = new Map();
  for (const event of events) {
    const own = deviceId && event.deviceId === deviceId && event.actorId === actorId;
    if (event.version <= baseVersion || own) continue;
    for (const field of event.fields ?? []) {
      changes.set(field, { version: event.version, changedBy: event.actorId, changedAt: event.createdAt });
    }
  }
  return changes;
}

// mine: [{ field, value, serverValue }]
export function findConflicts(mine, foreign) {
  return mine
    .filter(({ field, value, serverValue }) =>
      foreign.has(field) && JSON.stringify(value) !== JSON.stringify(serverValue))
    .map((change) => ({ ...change, ...foreign.get(change.field) }));
}
