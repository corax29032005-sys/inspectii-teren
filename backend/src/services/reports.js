import { Op, col, fn, literal } from 'sequelize';
import { EDITABLE } from '../domain/state-machine.js';

// Raportul central: toate agregările se fac în SQL, nu în memorie.
export async function summary(db, { from, to }) {
  const { Inspection, Delivery, User, Template } = db;
  const range = { ...(from && { [Op.gte]: from }), ...(to && { [Op.lte]: to }) };
  const where = from || to ? { dueDate: range } : {};
  const count = [fn('COUNT', col('Inspection.id')), 'total'];
  const averageScore = [fn('ROUND', fn('AVG', col('score')), 1), 'averageScore'];
  const critical = [fn('COALESCE', fn('SUM', col('criticalIssues')), 0), 'criticalIssues'];
  const approved = [literal(`SUM(CASE WHEN "Inspection"."status" = 'APPROVED' THEN 1 ELSE 0 END)`), 'approved'];
  const today = new Date().toISOString().slice(0, 10);

  const groupBy = (model, as) => Inspection.findAll({
    where, raw: true, nest: true,
    attributes: [count, approved, averageScore, critical],
    include: [{ model, as, attributes: ['id', 'name'] }],
    group: [col(`${as}.id`)], order: [[literal('total'), 'DESC'], [col(`${as}.id`), 'ASC']]
  });

  const [byStatus, byInspector, byTemplate, overdue, deliveries] = await Promise.all([
    Inspection.findAll({ where, raw: true, attributes: ['status', count], group: ['status'] }),
    groupBy(User, 'inspector'),
    groupBy(Template, 'template'),
    Inspection.count({ where: { [Op.and]: [where, { status: EDITABLE, dueDate: { [Op.lt]: today } }] } }),
    Delivery.findAll({
      raw: true, attributes: ['status', [fn('COUNT', col('Delivery.id')), 'total']], group: ['Delivery.status'],
      include: [{ model: Inspection, as: 'inspection', attributes: [], where, required: true }]
    })
  ]);
  const toObject = (rows) => Object.fromEntries(rows.map((r) => [r.status, r.total]));
  return {
    total: byStatus.reduce((sum, r) => sum + r.total, 0),
    overdue, byStatus: toObject(byStatus), byInspector, byTemplate, deliveries: toObject(deliveries)
  };
}
