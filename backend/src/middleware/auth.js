import jwt from 'jsonwebtoken';
import { AppError, forbidden } from '../errors.js';

const unauthorized = () => new AppError(401, 'UNAUTHENTICATED', 'Autentifică-te din nou.');

export function authenticate(db, config) {
  return async (req, _res, next) => {
    const [scheme, token] = (req.get('Authorization') ?? '').split(' ');
    if (scheme !== 'Bearer' || !token) throw unauthorized();
    let payload;
    try {
      payload = jwt.verify(token, config.jwtSecret, { algorithms: ['HS256'] });
    } catch {
      throw unauthorized();
    }
    // Rolul și starea contului se citesc din bază, nu din token: dezactivarea are efect imediat.
    const user = await db.User.findOne({ where: { id: payload.sub, active: true } });
    if (!user) throw unauthorized();
    req.user = user;

    const deviceId = req.get('X-Device-Id');
    if (deviceId && !/^[\w-]{8,64}$/.test(deviceId)) {
      throw new AppError(400, 'VALIDATION_ERROR', 'X-Device-Id trebuie să aibă 8-64 de caractere (litere, cifre, - și _).');
    }
    req.ctx = { user, deviceId: deviceId ?? null };
    next();
  };
}

export const requireRole = (role) => (req, _res, next) => {
  if (req.user.role !== role) throw forbidden();
  next();
};
