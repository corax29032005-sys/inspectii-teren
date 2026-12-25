// Eroare de aplicație: ajunge la client ca { error: { code, message, details } }.
export class AppError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }

  toJSON() {
    return { code: this.code, message: this.message, ...(this.details && { details: this.details }) };
  }
}

export const badRequest = (message, details) => new AppError(400, 'VALIDATION_ERROR', message, details);
export const notFound = (message = 'Resursa nu a fost găsită.') => new AppError(404, 'NOT_FOUND', message);
export const forbidden = (message = 'Nu ai dreptul să faci această operație.') => new AppError(403, 'FORBIDDEN', message);
export const conflict = (code, message, details) => new AppError(409, code, message, details);
