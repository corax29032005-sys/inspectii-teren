import bcrypt from 'bcryptjs';
import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import jwt from 'jsonwebtoken';
import { AppError, notFound } from '../errors.js';
import { requireRole } from '../middleware/auth.js';
import { createUserSchema, idParam, loginSchema, parse, updateUserSchema } from '../validation.js';

const publicUser = ({ id, name, email, role, active }) => ({ id, name, email, role, active });
export const hashPassword = (password) => bcrypt.hash(password, 10);

export function authRoutes(db, config, auth) {
  const router = Router();
  // Comparăm și când e-mailul nu există, ca durata răspunsului să nu trădeze conturile.
  const dummyHash = bcrypt.hashSync('parola-inexistenta', 10);
  const limiter = rateLimit({
    windowMs: 15 * 60 * 1000, limit: config.loginLimit, standardHeaders: true, legacyHeaders: false,
    skipSuccessfulRequests: true,
    handler: () => { throw new AppError(429, 'TOO_MANY_ATTEMPTS', 'Prea multe încercări. Revino peste 15 minute.'); }
  });

  router.post('/login', limiter, async (req, res) => {
    const { email, password } = parse(loginSchema, req.body);
    const user = await db.User.scope('withPassword').findOne({ where: { email, active: true } });
    const valid = await bcrypt.compare(password, user?.passwordHash ?? dummyHash);
    if (!user || !valid) throw new AppError(401, 'INVALID_CREDENTIALS', 'E-mail sau parolă greșită.');
    const token = jwt.sign({}, config.jwtSecret, { subject: String(user.id), expiresIn: config.jwtExpiresIn });
    res.json({ token, user: publicUser(user) });
  });

  router.get('/me', auth, (req, res) => res.json(publicUser(req.user)));
  return router;
}

export function userRoutes(db) {
  const router = Router();
  router.use(requireRole('MANAGER'));

  router.get('/', async (_req, res) => {
    res.json((await db.User.findAll({ order: ['name'] })).map(publicUser));
  });
  router.post('/', async (req, res) => {
    const { password, ...data } = parse(createUserSchema, req.body);
    const passwordHash = await hashPassword(password);
    const user = await db.write((t) => db.User.create({ ...data, passwordHash }, { transaction: t }));
    res.status(201).location(`/api/users/${user.id}`).json(publicUser(user));
  });
  router.patch('/:id', async (req, res) => {
    const id = idParam(req.params.id);
    const { active } = parse(updateUserSchema, req.body);
    if (id === req.user.id) throw new AppError(422, 'SELF_CHANGE', 'Nu îți poți schimba starea propriului cont.');
    const user = await db.write(async (t) => {
      const found = await db.User.findByPk(id, { transaction: t });
      if (!found) throw notFound();
      return found.update({ active }, { transaction: t });
    });
    res.json(publicUser(user));
  });
  return router;
}
