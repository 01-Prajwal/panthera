import express, { type NextFunction, type Request, type Response } from 'express';
import { z, ZodError } from 'zod';
import { getAsset, listAssets, saveAsset, type Db } from './db.js';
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

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export interface AppDeps {
  db: Db;
  rules: Rule[];
}

export function createApp({ db, rules }: AppDeps) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '100kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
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

  app.post('/api/assets', (req, res) => {
    const reading = readingSchema.parse(req.body);
    if (getAsset(db, reading.id)) throw new HttpError(409, 'asset already exists');
    res.status(201).json(saveAsset(db, reading, rules));
  });

  app.put('/api/assets/:id', (req, res) => {
    const id = assetId.parse(req.params.id);
    if (!getAsset(db, id)) throw new HttpError(404, 'asset not found');
    res.json(saveAsset(db, { id, ...readingBody.strict().parse(req.body) }, rules));
  });

  app.use('/api', (_req, _res, next) => next(new HttpError(404, 'not found')));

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
