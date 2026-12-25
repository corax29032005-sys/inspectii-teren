import { createHash, randomUUID } from 'node:crypto';
import express, { Router } from 'express';
import { Op } from 'sequelize';
import { AppError, conflict, notFound } from '../errors.js';
import { requireRole } from '../middleware/auth.js';
import {
  assignmentSchema, createInspectionSchema, draftRequestSchema, draftSchema, idParam, listSchema, parse,
  transitionSchema, uuidParam
} from '../validation.js';

const manager = requireRole('MANAGER');

// Tipul se stabilește din primii octeți, nu din ce declară clientul.
export function detectImage(buffer) {
  if (buffer.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return 'image/jpeg';
  if (buffer.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) return 'image/png';
  if (buffer.toString('latin1', 0, 4) === 'RIFF' && buffer.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

// Antetul Link cu prima, ultima, următoarea și precedenta pagină.
function pageLinks(req, { limit, offset }, total) {
  const link = (rel, value) => {
    const query = new URLSearchParams(req.query);
    query.set('limit', limit);
    query.set('offset', value);
    return `<${req.baseUrl}?${query}>; rel="${rel}"`;
  };
  const last = Math.max(0, Math.ceil(total / limit) - 1) * limit;
  return [
    link('first', 0), link('last', last),
    ...(offset + limit < total ? [link('next', offset + limit)] : []),
    ...(offset > 0 ? [link('prev', Math.max(0, offset - limit))] : [])
  ].join(', ');
}

export function inspectionRoutes(db, inspections) {
  const router = Router();
  const detail = async (req, res, id, status = 200) => res.status(status).json(await inspections.getDetail(req.user, id));

  router.param('id', (req, _res, next, value) => { req.params.id = uuidParam(value); next(); });
  router.param('photoId', (req, _res, next, value) => { req.params.photoId = uuidParam(value); next(); });

  router.get('/', async (req, res) => {
    const query = parse(listSchema, req.query);
    const where = {
      ...(query.status && { status: query.status }),
      ...(query.siteId && { siteId: query.siteId }),
      ...(query.templateId && { templateId: query.templateId }),
      ...(query.inspectorId && { inspectorId: query.inspectorId }),
      ...((query.dueFrom || query.dueTo) && {
        dueDate: { ...(query.dueFrom && { [Op.gte]: query.dueFrom }), ...(query.dueTo && { [Op.lte]: query.dueTo }) }
      }),
      // Pus ultimul: un inspector nu poate ieși din propriile inspecții prin ?inspectorId=
      ...(req.user.role === 'INSPECTOR' && { inspectorId: req.user.id })
    };
    const field = query.sort.replace('-', '');
    const { rows, count } = await db.Inspection.findAndCountAll({
      where, limit: query.limit, offset: query.offset,
      order: [[field, query.sort.startsWith('-') ? 'DESC' : 'ASC'], ['id', 'ASC']], // id: ordine stabilă la egalitate
      include: [
        { model: db.Site, as: 'site', required: true, ...(query.q && { where: { name: { [Op.substring]: query.q } } }) },
        { model: db.Template, as: 'template', attributes: ['id', 'name'] },
        { model: db.User, as: 'inspector', attributes: ['id', 'name'] }
      ]
    });
    res.set('X-Total-Count', String(count)).set('Link', pageLinks(req, query, count));
    res.json({ items: rows, total: count, limit: query.limit, offset: query.offset });
  });

  router.post('/', async (req, res) => {
    const data = parse(createInspectionSchema, { ...req.body, id: req.body?.id ?? randomUUID() });
    const { inspection, created } = await db.write((t) => inspections.create(req.ctx, data, t));
    res.location(`/api/inspections/${inspection.id}`);
    await detail(req, res, inspection.id, created ? 201 : 200);
  });

  router.get('/:id', (req, res) => detail(req, res, req.params.id));

  router.patch('/:id', async (req, res) => {
    const { baseVersion, ...changes } = parse(draftRequestSchema, req.body);
    const draft = parse(draftSchema, changes);
    await db.write((t) => inspections.saveDraft(req.ctx, req.params.id, baseVersion, draft, t));
    await detail(req, res, req.params.id);
  });

  router.post('/:id/transitions', async (req, res) => {
    const data = parse(transitionSchema, req.body);
    await db.write((t) => data.action === 'submit'
      ? inspections.submit(req.ctx, req.params.id, data.baseVersion, t)
      : inspections.review(req.ctx, req.params.id, data, t));
    await detail(req, res, req.params.id);
  });

  router.patch('/:id/assignment', manager, async (req, res) => {
    const data = parse(assignmentSchema, req.body);
    await db.write((t) => inspections.reassign(req.ctx, req.params.id, data, t));
    await detail(req, res, req.params.id);
  });

  router.get('/:id/history', async (req, res) => {
    await inspections.findVisible(req.user, req.params.id);
    res.json(await db.InspectionEvent.findAll({
      where: { inspectionId: req.params.id }, order: ['version'],
      attributes: ['version', 'type', 'fields', 'details', 'deviceId', 'occurredAt', 'createdAt'],
      include: [{ model: db.User, as: 'actor', attributes: ['id', 'name', 'role'] }]
    }));
  });

  // PUT cu id generat de client: retransmiterea aceleiași fotografii nu o dublează.
  router.put('/:id/photos/:photoId', express.raw({ type: ['image/*', 'application/octet-stream'], limit: '2mb' }), async (req, res) => {
    const mime = Buffer.isBuffer(req.body) ? detectImage(req.body) : null;
    if (!mime) throw new AppError(415, 'UNSUPPORTED_IMAGE', 'Trimite o imagine JPEG, PNG sau WebP.');
    const { created, inspection } = await db.write((t) => inspections.addPhoto(req.ctx, req.params.id, {
      id: req.params.photoId, mime, size: req.body.length, data: req.body,
      sha256: createHash('sha256').update(req.body).digest('hex'),
      itemId: req.query.itemId === undefined ? null : idParam(req.query.itemId)
    }, t));
    res.status(created ? 201 : 200).json({ id: req.params.photoId, version: inspection.version });
  });
  router.get('/:id/photos/:photoId', async (req, res) => {
    await inspections.findVisible(req.user, req.params.id);
    const photo = await db.Photo.scope('withData').findOne({ where: { id: req.params.photoId, inspectionId: req.params.id } });
    if (!photo) throw notFound('Fotografia nu a fost găsită.');
    res.type(photo.mime).set('Cache-Control', 'private, max-age=86400').send(photo.data);
  });
  router.delete('/:id/photos/:photoId', async (req, res) => {
    await db.write((t) => inspections.removePhoto(req.ctx, req.params.id, req.params.photoId, t));
    res.sendStatus(204);
  });

  const findDelivery = async (id, t) => {
    const delivery = await db.Delivery.findOne({ where: { inspectionId: id }, transaction: t });
    if (!delivery) throw notFound('Inspecția nu are o livrare către registru.');
    return delivery;
  };
  router.get('/:id/delivery', manager, async (req, res) => res.json(await findDelivery(req.params.id)));
  router.post('/:id/delivery/retries', manager, async (req, res) => {
    const delivery = await db.write(async (t) => {
      const found = await findDelivery(req.params.id, t);
      if (found.status !== 'FAILED') {
        throw conflict('INVALID_STATE', 'Se pot relua doar livrările eșuate.', { status: found.status });
      }
      // Cheia de idempotență rămâne aceeași.
      return found.update({ status: 'PENDING', attempts: 0, nextAttemptAt: new Date() }, { transaction: t });
    });
    res.status(202).json(delivery);
  });
  return router;
}
