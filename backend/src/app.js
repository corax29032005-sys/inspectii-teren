import fs from 'node:fs';
import cors from 'cors';
import express, { Router } from 'express';
import helmet from 'helmet';
import swaggerUi from 'swagger-ui-express';
import YAML from 'yaml';
import { frontend } from './frontend.js';
import { authenticate, requireRole } from './middleware/auth.js';
import { errorHandler, unknownRoute } from './middleware/errors.js';
import { networkSimulator } from './middleware/network-simulator.js';
import { authRoutes, userRoutes } from './routes/auth.js';
import { siteRoutes, templateRoutes } from './routes/catalog.js';
import { inspectionRoutes } from './routes/inspections.js';
import { inspectionService } from './services/inspections.js';
import { summary } from './services/reports.js';
import { syncService } from './services/sync.js';
import { parse, reportSchema, syncSchema } from './validation.js';

const openapi = YAML.parse(fs.readFileSync(new URL('../docs/openapi.yaml', import.meta.url), 'utf8'));

export function createApp(db, config) {
  const app = express();
  const auth = authenticate(db, config);
  const inspections = inspectionService(db);
  const sync = syncService(db, inspections);

  app.disable('x-powered-by');
  // Fără upgrade la HTTPS: local rulăm pe http, iar în producție se ocupă proxy-ul de HTTPS.
  // blob: în imagini, pentru fotografiile descărcate cu autentificare și afișate local.
  app.use(helmet({ contentSecurityPolicy: { directives: { upgradeInsecureRequests: null, imgSrc: ["'self'", 'data:', 'blob:'] } } }));
  app.use(cors({ origin: config.corsOrigins, exposedHeaders: ['X-Total-Count', 'Link', 'Location'] }));
  if (config.networkSimulator) app.use(networkSimulator);
  app.use(express.json({ limit: '1mb' }));

  const api = Router();
  api.get('/health', async (_req, res) => {
    await db.sequelize.query('SELECT 1');
    res.json({ status: 'ok' });
  });
  api.use('/docs', swaggerUi.serve, swaggerUi.setup(openapi));
  api.use('/auth', authRoutes(db, config, auth));

  api.use(auth); // tot ce urmează cere autentificare
  api.use('/users', userRoutes(db));
  api.use('/sites', siteRoutes(db));
  api.use('/templates', templateRoutes(db));
  api.use('/inspections', inspectionRoutes(db, inspections));
  api.get('/sync/snapshot', async (req, res) => res.json(await sync.snapshot(req.user)));
  api.post('/sync', async (req, res) => {
    const { operations } = parse(syncSchema, req.body);
    res.json(await sync.sync(req.ctx, operations));
  });
  api.get('/reports/summary', requireRole('MANAGER'), async (req, res) => {
    res.json(await summary(db, parse(reportSchema, req.query)));
  });

  app.use('/api', api);
  if (config.frontendDir) app.use(frontend(config.frontendDir));
  app.use(unknownRoute);
  app.use(errorHandler);
  return app;
}
