import express, { type NextFunction, type Request, type Response } from 'express';
import helmet from 'helmet';
import { z, ZodError } from 'zod';
import { LoginLimiter, login, logout, userForToken, type Role, type User } from './auth.js';
import { audit, getAsset, listAssets, listAudit, saveAsset, tx, type Db } from './db.js';
import type { Rule } from './rules.js';
import { ASSET_TYPES, STATUSES } from './types.js';

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'expected YYYY-MM-DD')
  .refine((s) => !Number.isNaN(Date.parse(s)), 'invalid date')
  .refine((s) => Date.parse(s) <= Date.now(), 'service date cannot be in the future');

const assetId = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/, 'id: 1-64 letters, digits, - or _');

const readingBody = z.object({
  type: z.enum(ASSET_TYPES),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  fuelPct: z.number().min(0).max(100),
  lastServiceDate: isoDate,
  faultCodes: z.array(z.string().trim().min(1).max(32)).max(50),
});
export const readingSchema = readingBody.extend({ id: assetId }).strict();

const listQuery = z.object({
  status: z.enum(STATUSES).optional(),
  type: z.enum(ASSET_TYPES).optional(),
});

const auditQuery = z.object({
  entityId: assetId.optional(),
  limit: z.coerce.number().int().min(1).max(500).default(100),
});

const loginBody = z.object({
  username: z.string().min(1).max(64),
  password: z.string().min(1).max(256),
});

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

declare module 'express-serve-static-core' {
  interface Request {
    user?: User;
    token?: string;
  }
}

export interface AppDeps {
  db: Db;
  rules: Rule[];
  /** Built web UI to serve (production). Omit in dev, where Vite serves it. */
  staticDir?: string;
  /** Origin of map tiles, allowed by the Content-Security-Policy. */
  tileOrigin?: string;
}

export function createApp({ db, rules, staticDir, tileOrigin = 'https://tile.openstreetmap.org' }: AppDeps) {
  const app = express();
  const limiter = new LoginLimiter();
  app.disable('x-powered-by');
  app.use(
    helmet({
      contentSecurityPolicy: { directives: { 'img-src': ["'self'", 'data:', tileOrigin] } },
      // OpenStreetMap refuses tile requests with no Referer; send only our origin, never paths.
      referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    }),
  );
  app.use(express.json({ limit: '100kb' }));

  const requireAuth = (req: Request, _res: Response, next: NextFunction) => {
    const token = req.get('authorization')?.match(/^Bearer (.+)$/)?.[1];
    const user = token && userForToken(db, token);
    if (!user) return next(new HttpError(401, 'login required'));
    req.user = user;
    req.token = token;
    next();
  };
  const requireRole = (role: Role) => (req: Request, _res: Response, next: NextFunction) =>
    next(req.user?.role === role ? undefined : new HttpError(403, `${role} role required`));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.post('/api/auth/login', (req, res) => {
    const { username, password } = loginBody.parse(req.body);
    if (limiter.blocked(username)) throw new HttpError(429, 'too many failed attempts, try again later');
    const result = login(db, username, password);
    if (!result) {
      limiter.fail(username);
      audit(db, { actor: username, action: 'auth.login_failed' });
      throw new HttpError(401, 'invalid username or password');
    }
    limiter.reset(username);
    audit(db, { actor: username, action: 'auth.login' });
    res.json({ token: result.token, user: { username: result.user.username, role: result.user.role } });
  });

  // Everything below needs a valid session.
  app.use('/api', requireAuth);

  app.post('/api/auth/logout', (req, res) => {
    logout(db, req.token!);
    audit(db, { actor: req.user!.username, action: 'auth.logout' });
    res.status(204).end();
  });

  app.get('/api/me', (req, res) => {
    res.json({ username: req.user!.username, role: req.user!.role });
  });

  app.get('/api/rules', (_req, res) => {
    res.json(rules);
  });

  app.get('/api/assets', (req, res) => {
    res.json(listAssets(db, listQuery.parse(req.query)));
  });

  app.get('/api/assets/:id', (req, res) => {
    const asset = getAsset(db, req.params.id);
    if (!asset) throw new HttpError(404, 'asset not found');
    res.json(asset);
  });

  app.post('/api/assets', requireRole('operator'), (req, res) => {
    const reading = readingSchema.parse(req.body);
    const created = tx(db, () => {
      if (getAsset(db, reading.id)) throw new HttpError(409, 'asset already exists');
      const after = saveAsset(db, reading, rules);
      audit(db, { actor: req.user!.username, action: 'asset.create', entityId: reading.id, after });
      return after;
    });
    res.status(201).json(created);
  });

  app.put('/api/assets/:id', requireRole('operator'), (req, res) => {
    const id = assetId.parse(req.params.id);
    const reading = { id, ...readingBody.strict().parse(req.body) };
    const updated = tx(db, () => {
      const before = getAsset(db, id);
      if (!before) throw new HttpError(404, 'asset not found');
      const after = saveAsset(db, reading, rules);
      audit(db, { actor: req.user!.username, action: 'asset.update', entityId: id, before, after });
      return after;
    });
    res.json(updated);
  });

  app.get('/api/audit', requireRole('operator'), (req, res) => {
    res.json(listAudit(db, auditQuery.parse(req.query)));
  });

  app.use('/api', (_req, _res, next) => next(new HttpError(404, 'not found')));

  if (staticDir) {
    app.use(express.static(staticDir));
    app.get('/{*splat}', (_req, res) => res.sendFile('index.html', { root: staticDir }));
  }

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof ZodError) {
      res.status(400).json({ error: 'validation failed', issues: err.issues });
    } else if (err instanceof HttpError) {
      res.status(err.status).json({ error: err.message });
    } else if (err instanceof SyntaxError && 'body' in err) {
      res.status(400).json({ error: 'malformed JSON' });
    } else {
      console.error(err);
      res.status(500).json({ error: 'internal error' });
    }
  });

  return app;
}
