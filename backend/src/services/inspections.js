import { AppError, badRequest, conflict, forbidden, notFound } from '../errors.js';
import { nextStatus } from '../domain/state-machine.js';
import { answerError, evaluate, missingRequired } from '../domain/answers.js';
import { findConflicts, foreignChanges } from '../domain/conflicts.js';

export const MAX_PHOTOS = 10;

// Toate modificările unei inspecții trec prin acest serviciu, indiferent dacă vin
// din API-ul online sau din coada de sincronizare. Astfel regulile sunt scrise o singură dată.
//
// ctx = { user, deviceId, occurredAt }; t = tranzacția de scriere deschisă de apelant.
export function inspectionService(db) {
  const { Inspection, Answer, Photo, Template, TemplateItem, Site, User, InspectionEvent, Delivery } = db;

  // O inspecție străină arată exact ca una inexistentă: 404, nu 403.
  async function findVisible(user, id, t) {
    const where = { id, ...(user.role === 'INSPECTOR' && { inspectorId: user.id }) };
    const inspection = await Inspection.findOne({ where, transaction: t });
    if (!inspection) throw notFound('Inspecția nu a fost găsită.');
    return inspection;
  }

  // Încarcă detaliile mai multor inspecții cu un număr fix de interogări, oricâte ar fi.
  // Nu folosim un singur JOIN: răspunsurile s-ar multiplica cu fotografiile.
  async function getDetails(list, t) {
    const ids = (key) => [...new Set(list.map((inspection) => inspection[key]))];
    const [templates, sites, inspectors, answers, photos] = await Promise.all([
      Template.findAll({ where: { id: ids('templateId') }, include: 'items', order: [['items', 'position', 'ASC']], transaction: t }),
      Site.findAll({ where: { id: ids('siteId') }, transaction: t }),
      User.findAll({ where: { id: ids('inspectorId') }, attributes: ['id', 'name'], transaction: t }),
      Answer.findAll({ where: { inspectionId: ids('id') }, order: ['templateItemId'], transaction: t }),
      Photo.findAll({ where: { inspectionId: ids('id') }, order: ['createdAt'], transaction: t })
    ]);
    const byId = (rows) => new Map(rows.map((row) => [row.id, row.toJSON()]));
    const [templateById, siteById, inspectorById] = [templates, sites, inspectors].map(byId);
    const group = (rows, map) => {
      const groups = new Map();
      for (const row of rows) groups.set(row.inspectionId, [...(groups.get(row.inspectionId) ?? []), map(row)]);
      return groups;
    };
    const answersOf = group(answers, (a) => ({ itemId: a.templateItemId, value: a.value, note: a.note }));
    const photosOf = group(photos, (p) => ({ id: p.id, itemId: p.templateItemId, mime: p.mime, size: p.size, sha256: p.sha256 }));
    return list.map((inspection) => ({
      ...inspection.toJSON(),
      template: templateById.get(inspection.templateId),
      site: siteById.get(inspection.siteId),
      inspector: inspectorById.get(inspection.inspectorId),
      answers: answersOf.get(inspection.id) ?? [],
      photos: photosOf.get(inspection.id) ?? []
    }));
  }

  const getDetail = async (user, id, t) => (await getDetails([await findVisible(user, id, t)], t))[0];

  // Crește versiunea doar dacă nimeni nu a modificat-o între timp și scrie evenimentul.
  // Trebuie să fie PRIMA scriere din operație: dacă eșuează, nu rămâne nimic pe jumătate.
  async function commitChange(inspection, ctx, { type, fields, details, changes = {} }, t) {
    const version = inspection.version + 1;
    const [updated] = await Inspection.update({ ...changes, version }, {
      where: { id: inspection.id, version: inspection.version }, transaction: t
    });
    if (updated !== 1) throw conflict('VERSION_CONFLICT', 'Inspecția a fost modificată între timp. Reîncearcă.');
    await writeEvent(inspection.id, version, ctx, { type, fields, details }, t);
    inspection.set({ ...changes, version });
  }

  const writeEvent = (id, version, ctx, { type, fields = [], details = null }, t) =>
    InspectionEvent.create({
      inspectionId: id, version, type, fields, details,
      actorId: ctx.user.id, deviceId: ctx.deviceId, occurredAt: ctx.occurredAt
    }, { transaction: t });

  async function changesByOthers(inspection, ctx, baseVersion, t) {
    if (baseVersion > inspection.version) {
      throw badRequest('baseVersion este mai mare decât versiunea de pe server.', { version: inspection.version });
    }
    const events = await InspectionEvent.findAll({
      where: { inspectionId: inspection.id, version: { [db.sequelize.Sequelize.Op.gt]: baseVersion } },
      order: ['version'], transaction: t
    });
    return foreignChanges(events, { baseVersion, actorId: ctx.user.id, deviceId: ctx.deviceId });
  }

  const conflictError = (conflicts, version) =>
    conflict('EDIT_CONFLICT', 'Aceleași câmpuri au fost modificate de pe alt dispozitiv.', { version, conflicts });

  async function create(ctx, data, t) {
    const { user } = ctx;
    const inspectorId = user.role === 'INSPECTOR' ? user.id : data.inspectorId;
    if (user.role === 'INSPECTOR' && data.inspectorId && data.inspectorId !== user.id) {
      throw forbidden('Un inspector poate crea inspecții doar pentru el.');
    }

    // Aceeași inspecție retrimisă (chiar și cu alt operationId) nu se creează a doua oară.
    const existing = await Inspection.findByPk(data.id, { transaction: t });
    if (existing) {
      const same = existing.inspectorId === inspectorId
        && existing.templateId === data.templateId && existing.siteId === data.siteId;
      if (same) return { inspection: existing, created: false };
      throw conflict('ID_UNAVAILABLE', 'Identificatorul inspecției nu poate fi folosit.');
    }

    const [inspector, template, site] = await Promise.all([
      User.findOne({ where: { id: inspectorId ?? null, role: 'INSPECTOR', active: true }, transaction: t }),
      Template.findOne({ where: { id: data.templateId, active: true }, transaction: t }),
      Site.findByPk(data.siteId, { transaction: t })
    ]);
    if (!inspector) throw badRequest('Inspectorul nu există sau este inactiv.', [{ path: 'inspectorId' }]);
    if (!template) throw badRequest('Șablonul nu există sau este inactiv.', [{ path: 'templateId' }]);
    if (!site) throw badRequest('Locația nu există.', [{ path: 'siteId' }]);

    const inspection = await Inspection.create({
      id: data.id, inspectorId, templateId: template.id, siteId: site.id,
      dueDate: data.dueDate, status: 'ASSIGNED', version: 1
    }, { transaction: t });
    await writeEvent(inspection.id, 1, ctx, { type: 'CREATED' }, t);
    return { inspection, created: true };
  }

  // changes = { notes?, answers?: [{ itemId, value, note? }] }
  async function saveDraft(ctx, id, baseVersion, changes, t) {
    const inspection = await findVisible(ctx.user, id, t);
    const status = nextStatus('edit', inspection.status, ctx.user.role);

    const items = await TemplateItem.findAll({ where: { templateId: inspection.templateId }, transaction: t });
    const itemsById = new Map(items.map((item) => [item.id, item]));
    const sent = changes.answers ?? [];
    const errors = [];
    const seen = new Set();
    sent.forEach((answer, i) => {
      const item = itemsById.get(answer.itemId);
      let message = item ? answerError(item, answer.value) : 'Întrebarea nu face parte din șablon.';
      if (seen.has(answer.itemId)) message = 'Întrebarea apare de două ori.';
      seen.add(answer.itemId);
      if (message) errors.push({ path: `answers.${i}`, itemId: answer.itemId, message });
    });
    if (errors.length) throw badRequest('Unele răspunsuri nu sunt valide.', errors);

    const stored = await Answer.findAll({ where: { inspectionId: id }, transaction: t });
    const storedById = new Map(stored.map((a) => [a.templateItemId, a]));
    const mine = sent.map((answer) => {
      const current = storedById.get(answer.itemId);
      return {
        field: `answer:${answer.itemId}`,
        itemId: answer.itemId,
        value: { value: answer.value, note: answer.note ?? current?.note ?? '' },
        serverValue: { value: current?.value ?? null, note: current?.note ?? '' }
      };
    });
    if (changes.notes !== undefined) {
      mine.push({ field: 'notes', value: changes.notes, serverValue: inspection.notes });
    }

    const conflicts = findConflicts(mine, await changesByOthers(inspection, ctx, baseVersion, t));
    if (conflicts.length) throw conflictError(conflicts, inspection.version);

    // Dacă serverul are deja exact aceste valori nu avem ce modifica.
    const changed = mine.filter((c) => JSON.stringify(c.value) !== JSON.stringify(c.serverValue));
    if (!changed.length) return inspection;

    await commitChange(inspection, ctx, {
      type: 'DRAFT_SAVED',
      fields: changed.map((c) => c.field),
      changes: { status, ...(changes.notes !== undefined && { notes: changes.notes }) }
    }, t);
    for (const { itemId, value } of changed.filter((c) => c.itemId)) {
      const current = storedById.get(itemId);
      if (current) await current.update(value, { transaction: t });
      else await Answer.create({ inspectionId: id, templateItemId: itemId, ...value }, { transaction: t });
    }
    return inspection;
  }

  async function submit(ctx, id, baseVersion, t) {
    const inspection = await findVisible(ctx.user, id, t);
    const status = nextStatus('submit', inspection.status, ctx.user.role);

    // Nu trimitem spre aprobare un conținut pe care inspectorul nu l-a văzut.
    const unseen = [...await changesByOthers(inspection, ctx, baseVersion, t)]
      .filter(([field]) => field !== 'assignment')
      .map(([field, info]) => ({ field, ...info }));
    if (unseen.length) throw conflictError(unseen, inspection.version);

    const [items, answers] = await Promise.all([
      TemplateItem.findAll({ where: { templateId: inspection.templateId }, order: ['position'], transaction: t }),
      Answer.findAll({ where: { inspectionId: id }, transaction: t })
    ]);
    const missing = missingRequired(items, answers);
    if (missing.length) {
      throw new AppError(422, 'INCOMPLETE', 'Mai sunt întrebări obligatorii fără răspuns.',
        missing.map((item) => ({ itemId: item.id, text: item.text })));
    }
    await commitChange(inspection, ctx, {
      type: 'SUBMITTED', fields: ['status'],
      changes: { status, submittedAt: new Date(), reviewReason: null, ...evaluate(items, answers) }
    }, t);
    return inspection;
  }

  // approve | reject | cancel. Managerul lucrează online, deci cerem exact versiunea curentă.
  async function review(ctx, id, { action, baseVersion, reason }, t) {
    const inspection = await findVisible(ctx.user, id, t);
    const status = nextStatus(action, inspection.status, ctx.user.role);
    if (baseVersion !== inspection.version) {
      throw conflict('VERSION_CONFLICT', 'Inspecția s-a schimbat de când ai deschis-o.', { version: inspection.version });
    }
    if (action !== 'approve' && !reason) throw badRequest('Motivul este obligatoriu.', [{ path: 'reason' }]);

    await commitChange(inspection, ctx, {
      type: status, fields: ['status'], details: reason ? { reason } : null,
      changes: { status, reviewerId: ctx.user.id, reviewedAt: new Date(), reviewReason: reason ?? null }
    }, t);
    if (action === 'approve') {
      // În aceeași tranzacție cu aprobarea: fie există ambele, fie niciuna (outbox).
      await Delivery.create({
        inspectionId: id, idempotencyKey: `inspection:${id}`, nextAttemptAt: new Date()
      }, { transaction: t });
    }
    return inspection;
  }

  async function reassign(ctx, id, { baseVersion, inspectorId, dueDate }, t) {
    const inspection = await findVisible(ctx.user, id, t);
    // După ce inspectorul a început, o realocare ar face inutilizabil ce a completat offline.
    if (inspection.status !== 'ASSIGNED') {
      throw conflict('INVALID_STATE', 'Doar inspecțiile neîncepute pot fi realocate.', { status: inspection.status });
    }
    if (baseVersion !== inspection.version) {
      throw conflict('VERSION_CONFLICT', 'Inspecția s-a schimbat de când ai deschis-o.', { version: inspection.version });
    }
    const changes = {};
    if (inspectorId !== undefined) {
      const inspector = await User.findOne({ where: { id: inspectorId, role: 'INSPECTOR', active: true }, transaction: t });
      if (!inspector) throw badRequest('Inspectorul nu există sau este inactiv.', [{ path: 'inspectorId' }]);
      changes.inspectorId = inspectorId;
    }
    if (dueDate !== undefined) changes.dueDate = dueDate;
    await commitChange(inspection, ctx, {
      type: 'REASSIGNED', fields: ['assignment'],
      details: { from: inspection.inspectorId, to: inspectorId ?? inspection.inspectorId, dueDate },
      changes
    }, t);
    return inspection;
  }

  async function addPhoto(ctx, id, photo, t) {
    const inspection = await findVisible(ctx.user, id, t);
    // Retransmiterea aceleiași fotografii e acceptată în orice stare, fiindcă nu schimbă nimic.
    const existing = await Photo.findByPk(photo.id, { transaction: t });
    if (existing) {
      if (existing.inspectionId === id && existing.sha256 === photo.sha256) return { inspection, created: false };
      throw conflict('ID_UNAVAILABLE', 'Identificatorul fotografiei nu poate fi folosit.');
    }
    const status = nextStatus('edit', inspection.status, ctx.user.role);
    if (photo.itemId != null) {
      const item = await TemplateItem.findOne({ where: { id: photo.itemId, templateId: inspection.templateId }, transaction: t });
      if (!item) throw badRequest('Întrebarea nu face parte din șablon.', [{ path: 'itemId' }]);
    }
    if (await Photo.count({ where: { inspectionId: id }, transaction: t }) >= MAX_PHOTOS) {
      throw new AppError(422, 'TOO_MANY_PHOTOS', `O inspecție poate avea cel mult ${MAX_PHOTOS} fotografii.`);
    }
    await commitChange(inspection, ctx, { type: 'PHOTO_ADDED', fields: [`photo:${photo.id}`], changes: { status } }, t);
    const { itemId, ...data } = photo;
    await Photo.create({ ...data, templateItemId: itemId, inspectionId: id }, { transaction: t });
    return { inspection, created: true };
  }

  async function removePhoto(ctx, id, photoId, t) {
    const inspection = await findVisible(ctx.user, id, t);
    const status = nextStatus('edit', inspection.status, ctx.user.role);
    const photo = await Photo.findOne({ where: { id: photoId, inspectionId: id }, transaction: t });
    if (!photo) return; // DELETE este idempotent
    await commitChange(inspection, ctx, { type: 'PHOTO_REMOVED', fields: [`photo:${photoId}`], changes: { status } }, t);
    await photo.destroy({ transaction: t });
  }

  return { findVisible, getDetail, getDetails, create, saveDraft, submit, review, reassign, addPhoto, removePhoto };
}
