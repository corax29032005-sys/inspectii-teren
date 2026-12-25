import { createHash } from 'node:crypto';
import { AppError, badRequest, forbidden } from '../errors.js';
import { createInspectionSchema, draftSchema, parse } from '../validation.js';

// JSON cu chei sortate: aceeași operație are același hash indiferent de ordinea câmpurilor.
const canonical = (value) => JSON.stringify(value, (_, v) =>
  v && typeof v === 'object' && !Array.isArray(v)
    ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, v[k]]))
    : v);
const hashOf = ({ type, inspectionId, baseVersion, payload }) =>
  createHash('sha256').update(canonical({ type, inspectionId, baseVersion, payload })).digest('hex');

export function syncService(db, inspections) {
  async function execute(ctx, { type, inspectionId, baseVersion, payload }, t) {
    switch (type) {
      case 'CREATE_INSPECTION': {
        const data = parse(createInspectionSchema, { ...payload, id: inspectionId });
        return (await inspections.create(ctx, data, t)).inspection;
      }
      case 'SAVE_DRAFT':
        return inspections.saveDraft(ctx, inspectionId, baseVersion, parse(draftSchema, payload), t);
      case 'SUBMIT':
        return inspections.submit(ctx, inspectionId, baseVersion, t);
      default:
        throw badRequest(`Tip de operație necunoscut: ${type}.`);
    }
  }

  // Efectul operației și înregistrarea ei se salvează în aceeași tranzacție.
  // Dacă răspunsul se pierde pe drum, retransmiterea primește rezultatul memorat.
  const process = (ctx, op) => db.write(async (t) => {
    const requestHash = hashOf(op);
    const previous = await db.SyncOperation.findOne({
      where: { userId: ctx.user.id, operationId: op.operationId }, transaction: t
    });
    if (previous) {
      if (previous.requestHash === requestHash) return { ...previous.result, duplicate: true };
      return {
        status: 'REJECTED',
        error: { code: 'OPERATION_ID_REUSED', message: 'operationId a fost folosit deja pentru alt conținut.' }
      };
    }

    let result;
    try {
      const inspection = await execute({ ...ctx, occurredAt: op.occurredAt }, op, t);
      result = { status: 'APPLIED', version: inspection.version };
    } catch (error) {
      // Erorile neașteptate anulează tranzacția și nu se memorează: clientul poate reîncerca.
      if (!(error instanceof AppError)) throw error;
      result = { status: error.code === 'EDIT_CONFLICT' ? 'CONFLICT' : 'REJECTED', error: error.toJSON() };
    }
    await db.SyncOperation.create({
      userId: ctx.user.id, operationId: op.operationId, requestHash, result
    }, { transaction: t });
    return { ...result, duplicate: false };
  });

  async function sync(ctx, operations) {
    if (ctx.user.role !== 'INSPECTOR') throw forbidden('Doar inspectorii sincronizează inspecții.');
    const results = [];
    const blocked = new Set();
    for (const op of operations) {
      const base = { operationId: op.operationId, inspectionId: op.inspectionId };
      if (blocked.has(op.inspectionId)) {
        // Operațiile următoare depind de cea eșuată. Nu se memorează, deci pot fi retrimise.
        results.push({ ...base, status: 'SKIPPED' });
        continue;
      }
      const result = await process(ctx, op);
      if (result.status !== 'APPLIED') blocked.add(op.inspectionId);
      results.push({ ...base, ...result });
    }

    // Starea finală de pe server pentru inspecțiile atinse, ca să se poată actualiza clientul.
    // Interogarea după inspectorId le lasă deoparte pe cele străine sau inexistente.
    const touched = await db.Inspection.findAll({
      where: { id: [...new Set(operations.map((op) => op.inspectionId))], inspectorId: ctx.user.id }
    });
    return { results, inspections: await inspections.getDetails(touched) };
  }

  // Tot ce îi trebuie inspectorului ca să lucreze fără rețea.
  async function snapshot(user) {
    if (user.role !== 'INSPECTOR') throw forbidden('Doar inspectorii descarcă date pentru lucru offline.');
    const { Op } = db.sequelize.Sequelize;
    const [open, templates, sites] = await Promise.all([
      db.Inspection.findAll({
        order: ['dueDate', 'id'],
        where: { inspectorId: user.id, status: { [Op.notIn]: ['APPROVED', 'CANCELLED'] } }
      }),
      db.Template.findAll({ where: { active: true }, include: 'items', order: ['id', ['items', 'position', 'ASC']] }),
      db.Site.findAll({ order: ['name'] })
    ]);
    return { generatedAt: new Date().toISOString(), inspections: await inspections.getDetails(open), templates, sites };
  }

  return { sync, snapshot };
}
