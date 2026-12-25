import { z } from 'zod';
import { badRequest } from './errors.js';
import { STATUSES } from './domain/state-machine.js';
import { ITEM_TYPES } from './domain/answers.js';
import { ROLES } from './db/models.js';

z.config(z.locales.ro());

export function parse(schema, input) {
  const result = schema.safeParse(input ?? {});
  if (result.success) return result.data;
  throw badRequest('Datele trimise nu sunt valide.',
    result.error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message })));
}

const id = z.number().int().positive();
const uuid = z.guid().toLowerCase();
const text = (max) => z.string().trim().min(1).max(max);
const baseVersion = z.number().int().min(0);

export const uuidParam = (value) => parse(uuid, value);
export const idParam = (value) => parse(z.coerce.number().int().positive(), value);

export const loginSchema = z.object({ email: z.string().max(200).trim().toLowerCase(), password: z.string().min(1).max(72) });
export const createUserSchema = z.object({
  name: text(100), email: z.string().trim().toLowerCase().max(200).pipe(z.email()),
  password: z.string().min(10).max(72), role: z.enum(ROLES)
});
export const updateUserSchema = z.object({ active: z.boolean() });

export const siteSchema = z.object({ name: text(150), address: text(250), city: text(100) });

const itemSchema = z.object({
  text: text(250),
  type: z.enum(ITEM_TYPES),
  required: z.boolean().default(true),
  critical: z.boolean().default(false),
  options: z.array(text(100)).min(2).max(20).nullish(),
  min: z.number().nullish(),
  max: z.number().nullish()
}).superRefine((item, ctx) => {
  const issue = (path, message) => ctx.addIssue({ code: 'custom', path: [path], message });
  if (item.type === 'CHOICE' && !item.options) issue('options', 'Întrebările CHOICE au nevoie de opțiuni.');
  if (item.type !== 'CHOICE' && item.options) issue('options', 'Doar întrebările CHOICE au opțiuni.');
  if (item.type !== 'NUMBER' && (item.min != null || item.max != null)) issue('min', 'Doar întrebările NUMBER au limite.');
  if (item.min != null && item.max != null && item.min > item.max) issue('min', 'min nu poate depăși max.');
});
export const templateSchema = z.object({
  name: text(150), description: z.string().trim().max(1000).default(''), items: z.array(itemSchema).min(1).max(100)
});
export const templateActiveSchema = z.object({ active: z.boolean() });

export const createInspectionSchema = z.object({
  id: uuid, templateId: id, siteId: id, inspectorId: id.optional(), dueDate: z.iso.date().nullish()
});
export const draftSchema = z.object({
  notes: z.string().max(5000).optional(),
  answers: z.array(z.object({
    itemId: id,
    value: z.union([z.boolean(), z.number(), z.string(), z.null()]),
    note: z.string().max(1000).optional()
  })).max(100).optional()
}).refine((d) => d.notes !== undefined || d.answers?.length, 'Trimite notes sau cel puțin un răspuns.');
export const draftRequestSchema = z.object({ baseVersion }).loose();

export const transitionSchema = z.object({
  action: z.enum(['submit', 'approve', 'reject', 'cancel']), baseVersion, reason: text(1000).optional()
});
export const assignmentSchema = z.object({
  baseVersion, inspectorId: id.optional(), dueDate: z.iso.date().nullable().optional()
}).refine((d) => d.inspectorId !== undefined || d.dueDate !== undefined, 'Trimite inspectorId sau dueDate.');

// Plicul operației se validează strict; conținutul (payload) se validează separat pentru
// fiecare operație, ca una greșită să nu le blocheze pe celelalte din coadă.
export const syncSchema = z.object({
  operations: z.array(z.object({
    operationId: uuid,
    type: z.string().max(40),
    inspectionId: uuid,
    baseVersion: baseVersion.default(0),
    occurredAt: z.iso.datetime({ offset: true }).optional(),
    payload: z.record(z.string(), z.unknown()).default({})
  })).min(1).max(50)
});

const queryId = z.coerce.number().int().positive().optional();
export const SORT_FIELDS = ['dueDate', 'updatedAt', 'createdAt', 'status', 'score'];
export const listSchema = z.object({
  status: z.string().transform((s) => s.split(',')).pipe(z.array(z.enum(STATUSES))).optional(),
  inspectorId: queryId, siteId: queryId, templateId: queryId,
  dueFrom: z.iso.date().optional(), dueTo: z.iso.date().optional(),
  q: z.string().trim().max(100).optional(),
  sort: z.string().regex(new RegExp(`^-?(${SORT_FIELDS.join('|')})$`), `Sortare permisă: ${SORT_FIELDS.join(', ')} (cu „-” pentru descrescător).`).default('dueDate'),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).default(0)
});
export const reportSchema = z.object({ from: z.iso.date().optional(), to: z.iso.date().optional() });
