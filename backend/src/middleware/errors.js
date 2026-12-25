import { ForeignKeyConstraintError, UniqueConstraintError } from 'sequelize';
import { AppError, conflict, notFound } from '../errors.js';

export const unknownRoute = () => { throw notFound('Adresa nu există.'); };

function toAppError(error) {
  if (error instanceof AppError) return error;
  if (error instanceof UniqueConstraintError) return conflict('ALREADY_EXISTS', 'Există deja o înregistrare cu aceste date.');
  if (error instanceof ForeignKeyConstraintError) return conflict('IN_USE', 'Înregistrarea este folosită de alte date.');
  if (error.type === 'entity.too.large') return new AppError(413, 'TOO_LARGE', 'Conținutul trimis este prea mare.');
  if (error.type === 'entity.parse.failed') return new AppError(400, 'INVALID_JSON', 'Corpul cererii nu este JSON valid.');
  return null;
}

// eslint-disable-next-line no-unused-vars -- Express recunoaște handlerul de erori după cele 4 argumente
export function errorHandler(error, req, res, _next) {
  const known = toAppError(error);
  // În jurnal nu ajung corpul cererii, antetele sau tokenul.
  if (!known) console.error(`${req.method} ${req.path}:`, error);
  const out = known ?? new AppError(500, 'INTERNAL', 'A apărut o eroare. Încearcă din nou.');
  res.status(out.status).json({ error: out.toJSON() });
}
