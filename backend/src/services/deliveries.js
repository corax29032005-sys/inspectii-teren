import { Op } from 'sequelize';
import { backoffDelay } from '../domain/backoff.js';

// Lucrătorul care trimite rapoartele aprobate către registrul extern.
// Starea este în baza de date, deci o repornire a serverului nu pierde nimic.
// PENDING -> SENDING -> DELIVERED | PENDING (reîncercare) | FAILED
export function deliveryWorker(db, client, options, { now = () => new Date(), random = Math.random } = {}) {
  const { Delivery, Inspection, Answer, Site, Template, User } = db;
  // Dacă procesul cade în timpul trimiterii, livrarea se reia după expirarea rezervării.
  const leaseMs = options.timeoutMs * 2 + 1000;

  const claim = () => db.write(async (t) => {
    const time = now();
    const delivery = await Delivery.findOne({
      where: {
        [Op.or]: [
          { status: 'PENDING', nextAttemptAt: { [Op.lte]: time } },
          { status: 'SENDING', leaseUntil: { [Op.lte]: time } }
        ]
      },
      order: ['nextAttemptAt', 'id'], transaction: t
    });
    if (!delivery) return null;
    if (delivery.attempts >= options.maxAttempts) {
      // Ultima încercare s-a întrerupt fără rezultat.
      await delivery.update({ status: 'FAILED', leaseUntil: null, lastError: 'INTERRUPTED' }, { transaction: t });
      return delivery;
    }
    return delivery.update({
      status: 'SENDING', attempts: delivery.attempts + 1, leaseUntil: new Date(time.getTime() + leaseMs)
    }, { transaction: t });
  });

  async function buildReport(inspectionId) {
    const inspection = await Inspection.findByPk(inspectionId, {
      include: [
        { model: Site, as: 'site' }, { model: Template, as: 'template' },
        { model: User, as: 'inspector', attributes: ['name'] }, { model: Answer, as: 'answers' }
      ]
    });
    return {
      inspectionId, approvedAt: inspection.reviewedAt, score: inspection.score,
      criticalIssues: inspection.criticalIssues,
      site: { name: inspection.site.name, address: inspection.site.address, city: inspection.site.city },
      template: inspection.template.name, inspector: inspection.inspector.name,
      answers: inspection.answers.map((a) => ({ itemId: a.templateItemId, value: a.value, note: a.note }))
    };
  }

  // Rezultatul se scrie doar dacă rezervarea este încă a noastră.
  const finish = (delivery, values) => db.write((t) => Delivery.update({ ...values, leaseUntil: null }, {
    where: { id: delivery.id, status: 'SENDING', attempts: delivery.attempts }, transaction: t
  }));

  // Procesează cel mult o livrare. Întoarce livrarea sau null dacă nu e nimic de făcut.
  async function runOnce() {
    const delivery = await claim();
    if (!delivery || delivery.status === 'FAILED') return delivery;
    try {
      const receipt = await client.send(delivery.idempotencyKey, await buildReport(delivery.inspectionId));
      await finish(delivery, {
        status: 'DELIVERED', externalReference: receipt.reference, deliveredAt: now(), lastError: null
      });
    } catch (error) {
      const giveUp = !error.retryable || delivery.attempts >= options.maxAttempts;
      const delay = backoffDelay(delivery.attempts, options, error.retryAfterMs, random);
      await finish(delivery, giveUp
        ? { status: 'FAILED', lastError: error.code ?? 'INTERNAL' }
        : { status: 'PENDING', lastError: error.code, nextAttemptAt: new Date(now().getTime() + delay) });
      if (!error.code) console.error('Eroare neașteptată la livrare:', error);
    }
    return delivery.reload();
  }

  let timer = null;
  let running = Promise.resolve();
  let stopped = true;
  const loop = async () => {
    try {
      while (!stopped && await runOnce());
    } catch (error) {
      console.error('Lucrătorul de livrări a întâmpinat o eroare:', error);
    }
    if (!stopped) timer = setTimeout(() => { running = loop(); }, options.pollMs);
  };
  return {
    runOnce,
    start() { stopped = false; running = loop(); },
    async stop() { stopped = true; clearTimeout(timer); await running; }
  };
}
