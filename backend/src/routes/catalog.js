import { Router } from 'express';
import { conflict, notFound } from '../errors.js';
import { requireRole } from '../middleware/auth.js';
import { idParam, parse, siteSchema, templateActiveSchema, templateSchema } from '../validation.js';

const manager = requireRole('MANAGER');

export function siteRoutes(db) {
  const router = Router();
  const find = async (id, t) => {
    const site = await db.Site.findByPk(idParam(id), { transaction: t });
    if (!site) throw notFound('Locația nu a fost găsită.');
    return site;
  };
  router.get('/', async (_req, res) => res.json(await db.Site.findAll({ order: ['name'] })));
  router.get('/:id', async (req, res) => res.json(await find(req.params.id)));
  router.post('/', manager, async (req, res) => {
    const data = parse(siteSchema, req.body);
    const site = await db.write((t) => db.Site.create(data, { transaction: t }));
    res.status(201).location(`/api/sites/${site.id}`).json(site);
  });
  router.put('/:id', manager, async (req, res) => {
    const data = parse(siteSchema, req.body);
    res.json(await db.write(async (t) => (await find(req.params.id, t)).update(data, { transaction: t })));
  });
  router.delete('/:id', manager, async (req, res) => {
    await db.write(async (t) => (await find(req.params.id, t)).destroy({ transaction: t }));
    res.sendStatus(204);
  });
  return router;
}

export function templateRoutes(db) {
  const router = Router();
  const find = async (id, t) => {
    const template = await db.Template.findByPk(idParam(id), {
      include: 'items', order: [['items', 'position', 'ASC']], transaction: t
    });
    if (!template) throw notFound('Șablonul nu a fost găsit.');
    return template;
  };
  const saveItems = (templateId, items, t) => db.TemplateItem.bulkCreate(
    items.map((item, i) => ({ ...item, position: i + 1, templateId })), { transaction: t }
  );

  router.get('/', async (req, res) => {
    // Inspectorii văd doar șabloanele active.
    const where = req.user.role === 'MANAGER' ? {} : { active: true };
    res.json(await db.Template.findAll({ where, include: 'items', order: ['name', ['items', 'position', 'ASC']] }));
  });
  router.get('/:id', async (req, res) => res.json(await find(req.params.id)));

  router.post('/', manager, async (req, res) => {
    const { items, ...data } = parse(templateSchema, req.body);
    const id = await db.write(async (t) => {
      const template = await db.Template.create(data, { transaction: t });
      await saveItems(template.id, items, t);
      return template.id;
    });
    res.status(201).location(`/api/templates/${id}`).json(await find(id));
  });

  // Un șablon folosit nu se mai modifică: ar schimba retroactiv inspecțiile completate.
  router.put('/:id', manager, async (req, res) => {
    const { items, ...data } = parse(templateSchema, req.body);
    await db.write(async (t) => {
      const template = await find(req.params.id, t);
      if (await db.Inspection.count({ where: { templateId: template.id }, transaction: t })) {
        throw conflict('TEMPLATE_IN_USE', 'Șablonul este folosit. Creează unul nou și dezactivează-l pe acesta.');
      }
      await db.TemplateItem.destroy({ where: { templateId: template.id }, transaction: t });
      await template.update(data, { transaction: t });
      await saveItems(template.id, items, t);
    });
    res.json(await find(req.params.id));
  });
  router.patch('/:id', manager, async (req, res) => {
    const { active } = parse(templateActiveSchema, req.body);
    await db.write(async (t) => (await find(req.params.id, t)).update({ active }, { transaction: t }));
    res.json(await find(req.params.id));
  });
  return router;
}
