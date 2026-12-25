import { DataTypes } from 'sequelize';
import { STATUSES } from '../domain/state-machine.js';
import { ITEM_TYPES } from '../domain/answers.js';

export const ROLES = ['INSPECTOR', 'MANAGER'];
export const DELIVERY_STATUSES = ['PENDING', 'SENDING', 'DELIVERED', 'FAILED'];

// Coloană TEXT care păstrează o valoare JSON.
const json = (name) => ({
  type: DataTypes.TEXT,
  get() {
    const raw = this.getDataValue(name);
    return raw == null ? null : JSON.parse(raw);
  },
  set(value) {
    this.setDataValue(name, value == null ? null : JSON.stringify(value));
  }
});

const required = (type, extra = {}) => ({ type, allowNull: false, ...extra });
const oneOf = (values, extra = {}) => required(DataTypes.STRING, { validate: { isIn: [values] }, ...extra });

export function defineModels(sequelize) {
  const User = sequelize.define('User', {
    name: required(DataTypes.STRING),
    email: required(DataTypes.STRING, { unique: true, validate: { isEmail: true } }),
    passwordHash: required(DataTypes.STRING),
    role: oneOf(ROLES),
    active: required(DataTypes.BOOLEAN, { defaultValue: true })
  }, {
    // Hash-ul parolei nu iese din bază decât dacă este cerut explicit.
    defaultScope: { attributes: { exclude: ['passwordHash'] } },
    scopes: { withPassword: {} }
  });

  const Site = sequelize.define('Site', {
    name: required(DataTypes.STRING),
    address: required(DataTypes.STRING),
    city: required(DataTypes.STRING)
  });

  const Template = sequelize.define('Template', {
    name: required(DataTypes.STRING),
    description: DataTypes.TEXT,
    active: required(DataTypes.BOOLEAN, { defaultValue: true })
  });

  const TemplateItem = sequelize.define('TemplateItem', {
    position: required(DataTypes.INTEGER),
    text: required(DataTypes.STRING),
    type: oneOf(ITEM_TYPES),
    required: required(DataTypes.BOOLEAN, { defaultValue: true }),
    critical: required(DataTypes.BOOLEAN, { defaultValue: false }),
    options: json('options'),
    min: DataTypes.FLOAT,
    max: DataTypes.FLOAT
  }, { timestamps: false, indexes: [{ unique: true, fields: ['templateId', 'position'] }] });

  const Inspection = sequelize.define('Inspection', {
    // UUID generat de client: inspecția are identitate și înainte să ajungă la server.
    id: { type: DataTypes.UUID, primaryKey: true },
    status: oneOf(STATUSES),
    version: required(DataTypes.INTEGER, { defaultValue: 1 }),
    dueDate: DataTypes.DATEONLY,
    notes: required(DataTypes.TEXT, { defaultValue: '' }),
    submittedAt: DataTypes.DATE,
    reviewedAt: DataTypes.DATE,
    reviewReason: DataTypes.TEXT,
    score: DataTypes.INTEGER,
    criticalIssues: DataTypes.INTEGER
  }, { indexes: [{ fields: ['inspectorId', 'status'] }, { fields: ['status', 'dueDate'] }] });

  const Answer = sequelize.define('Answer', {
    value: json('value'),
    note: required(DataTypes.TEXT, { defaultValue: '' })
  }, { indexes: [{ unique: true, fields: ['inspectionId', 'templateItemId'] }] });

  const Photo = sequelize.define('Photo', {
    id: { type: DataTypes.UUID, primaryKey: true },
    mime: required(DataTypes.STRING),
    size: required(DataTypes.INTEGER),
    sha256: required(DataTypes.STRING(64)),
    data: required(DataTypes.BLOB)
  }, {
    updatedAt: false,
    defaultScope: { attributes: { exclude: ['data'] } },
    scopes: { withData: {} }
  });

  // Istoricul inspecției: exact un eveniment pentru fiecare versiune.
  // Din el se detectează conflictele, iar indexul unic face imposibile două
  // modificări care să producă aceeași versiune.
  const InspectionEvent = sequelize.define('InspectionEvent', {
    version: required(DataTypes.INTEGER),
    type: required(DataTypes.STRING),
    deviceId: DataTypes.STRING,
    fields: json('fields'),
    details: json('details'),
    occurredAt: DataTypes.DATE
  }, { updatedAt: false, indexes: [{ unique: true, fields: ['inspectionId', 'version'] }] });

  // Operațiile de sincronizare deja procesate (deduplicarea retransmisiilor).
  const SyncOperation = sequelize.define('SyncOperation', {
    operationId: required(DataTypes.UUID),
    requestHash: required(DataTypes.STRING(64)),
    result: json('result')
  }, { updatedAt: false, indexes: [{ unique: true, fields: ['userId', 'operationId'] }] });

  // Outbox: livrarea raportului aprobat către registrul extern.
  const Delivery = sequelize.define('Delivery', {
    idempotencyKey: required(DataTypes.STRING, { unique: true }),
    status: oneOf(DELIVERY_STATUSES, { defaultValue: 'PENDING' }),
    attempts: required(DataTypes.INTEGER, { defaultValue: 0 }),
    nextAttemptAt: required(DataTypes.DATE),
    leaseUntil: DataTypes.DATE,
    lastError: DataTypes.STRING,
    externalReference: { type: DataTypes.STRING, unique: true },
    deliveredAt: DataTypes.DATE
  }, { indexes: [{ fields: ['status', 'nextAttemptAt'] }] });

  const owned = (name, onDelete = 'RESTRICT') => ({ foreignKey: { name, allowNull: false }, onDelete });

  Template.hasMany(TemplateItem, { as: 'items', ...owned('templateId', 'CASCADE') });
  TemplateItem.belongsTo(Template, owned('templateId', 'CASCADE'));

  Inspection.belongsTo(User, { as: 'inspector', ...owned('inspectorId') });
  Inspection.belongsTo(User, { as: 'reviewer', foreignKey: 'reviewerId' });
  Inspection.belongsTo(Template, { as: 'template', ...owned('templateId') });
  Inspection.belongsTo(Site, { as: 'site', ...owned('siteId') });

  Inspection.hasMany(Answer, { as: 'answers', ...owned('inspectionId', 'CASCADE') });
  Answer.belongsTo(Inspection, owned('inspectionId', 'CASCADE'));
  Answer.belongsTo(TemplateItem, { as: 'item', ...owned('templateItemId') });

  Inspection.hasMany(Photo, { as: 'photos', ...owned('inspectionId', 'CASCADE') });
  Photo.belongsTo(Inspection, owned('inspectionId', 'CASCADE'));
  Photo.belongsTo(TemplateItem, { foreignKey: 'templateItemId' });

  Inspection.hasMany(InspectionEvent, { as: 'events', ...owned('inspectionId', 'CASCADE') });
  InspectionEvent.belongsTo(Inspection, owned('inspectionId', 'CASCADE'));
  InspectionEvent.belongsTo(User, { as: 'actor', ...owned('actorId') });

  SyncOperation.belongsTo(User, owned('userId'));

  Inspection.hasOne(Delivery, { as: 'delivery', foreignKey: { name: 'inspectionId', allowNull: false, unique: true } });
  Delivery.belongsTo(Inspection, { as: 'inspection', foreignKey: { name: 'inspectionId', allowNull: false, unique: true } });

  return { User, Site, Template, TemplateItem, Inspection, Answer, Photo, InspectionEvent, SyncOperation, Delivery };
}
