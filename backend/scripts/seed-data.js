// Date sintetice reproductibile (doar termenele sunt relative la ziua rulării).
import { hashPassword } from '../src/routes/auth.js';
import { inspectionService } from '../src/services/inspections.js';

export const SEED_PASSWORD = 'Inspectii2026!';

const TEMPLATES = [
  {
    name: 'Protecția împotriva incendiilor', description: 'Verificare periodică PSI',
    items: [
      { text: 'Stingătoarele sunt în termen?', type: 'BOOLEAN', critical: true },
      { text: 'Căile de evacuare sunt libere?', type: 'BOOLEAN', critical: true },
      { text: 'Câte stingătoare există?', type: 'NUMBER', min: 2 },
      { text: 'Iluminatul de urgență funcționează?', type: 'BOOLEAN' },
      { text: 'Observații despre instalația electrică', type: 'TEXT', required: false }
    ]
  },
  {
    name: 'Igienă în spații alimentare', description: 'Depozitare și curățenie',
    items: [
      { text: 'Temperatura din frigider (°C)', type: 'NUMBER', min: 0, max: 5, critical: true },
      { text: 'Suprafețele de lucru sunt curate?', type: 'BOOLEAN' },
      { text: 'Starea generală', type: 'CHOICE', options: ['Bună', 'Acceptabilă', 'Slabă'] },
      { text: 'Alimentele sunt etichetate?', type: 'BOOLEAN', critical: true },
      { text: 'Recomandări', type: 'TEXT', required: false }
    ]
  },
  {
    name: 'Echipamente de lucru', description: 'Siguranța echipamentelor',
    items: [
      { text: 'Echipamentele au verificarea tehnică la zi?', type: 'BOOLEAN', critical: true },
      { text: 'Personalul poartă echipament de protecție?', type: 'BOOLEAN' },
      { text: 'Nivelul de zgomot (dB)', type: 'NUMBER', max: 87 },
      { text: 'Gradul de uzură', type: 'CHOICE', options: ['Redus', 'Mediu', 'Ridicat'] }
    ]
  }
];
const CITIES = ['București', 'Cluj-Napoca', 'Iași', 'Timișoara', 'Constanța'];
const INSPECTORS = ['Ana Exemplu', 'Bogdan Exemplu', 'Carmen Exemplu', 'Dan Exemplu', 'Elena Exemplu'];

// Generator pseudoaleator cu sămânță fixă (mulberry32).
function randomFrom(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export async function seed(db, { count = 40 } = {}) {
  const random = randomFrom(7);
  const pick = (list) => list[Math.floor(random() * list.length)];
  const uuid = () => 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => Math.floor(random() * 16).toString(16));
  const passwordHash = await hashPassword(SEED_PASSWORD);
  const user = (name, email, role) => ({ name, email, role, passwordHash });

  const { managers, inspectors, sites, templates } = await db.write(async (t) => {
    const options = { transaction: t };
    const managers = await db.User.bulkCreate([
      user('Maria Manager', 'manager1@exemplu.ro', 'MANAGER'), user('Mihai Manager', 'manager2@exemplu.ro', 'MANAGER')
    ], options);
    const inspectors = await db.User.bulkCreate(
      INSPECTORS.map((name, i) => user(name, `inspector${i + 1}@exemplu.ro`, 'INSPECTOR')), options);
    const sites = await db.Site.bulkCreate(Array.from({ length: 10 }, (_, i) => ({
      name: `Punct de lucru ${i + 1}`, address: `Strada Exemplului nr. ${i + 1}`, city: CITIES[i % CITIES.length]
    })), options);
    const templates = [];
    for (const { items, ...data } of TEMPLATES) {
      const template = await db.Template.create(data, options);
      const saved = await db.TemplateItem.bulkCreate(
        items.map((item, i) => ({ ...item, position: i + 1, templateId: template.id })), options);
      templates.push({ id: template.id, items: saved });
    }
    return { managers, inspectors, sites, templates };
  });

  const answerFor = (item) => {
    if (item.type === 'BOOLEAN') return random() < 0.8;
    if (item.type === 'NUMBER') return Math.round((item.min ?? 60) + random() * ((item.max ?? 90) - (item.min ?? 60)) * 1.1);
    if (item.type === 'CHOICE') return pick(item.options);
    return 'Text demonstrativ.';
  };

  // Folosim serviciul real, deci seed-ul respectă aceleași reguli și are istoric complet.
  const service = inspectionService(db);
  const targets = ['ASSIGNED', 'ASSIGNED', 'IN_PROGRESS', 'IN_PROGRESS', 'SUBMITTED', 'APPROVED', 'REJECTED', 'CANCELLED'];
  for (let i = 0; i < count; i += 1) {
    const target = targets[i % targets.length];
    const inspector = { user: inspectors[i % inspectors.length], deviceId: `seed-device-${i % inspectors.length}` };
    const manager = { user: managers[i % managers.length], deviceId: null };
    const template = pick(templates);
    const id = uuid();
    const dueDate = new Date(Date.now() + Math.round(random() * 40 - 10) * 86400000).toISOString().slice(0, 10);
    await db.write(async (t) => {
      let { inspection } = await service.create(manager, {
        id, inspectorId: inspector.user.id, templateId: template.id, siteId: pick(sites).id, dueDate
      }, t);
      if (target === 'ASSIGNED') return;
      if (target === 'CANCELLED') {
        await service.review(manager, id, { action: 'cancel', baseVersion: 1, reason: 'Locația este închisă.' }, t);
        return;
      }
      const items = target === 'IN_PROGRESS' ? template.items.slice(0, 2) : template.items;
      inspection = await service.saveDraft(inspector, id, inspection.version, {
        notes: 'Inspecție demonstrativă.', answers: items.map((item) => ({ itemId: item.id, value: answerFor(item) }))
      }, t);
      if (target === 'IN_PROGRESS') return;
      inspection = await service.submit(inspector, id, inspection.version, t);
      if (target === 'SUBMITTED') return;
      await service.review(manager, id, target === 'APPROVED'
        ? { action: 'approve', baseVersion: inspection.version }
        : { action: 'reject', baseVersion: inspection.version, reason: 'Completează observațiile.' }, t);
    });
  }
}
