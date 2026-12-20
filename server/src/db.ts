import { DatabaseSync } from 'node:sqlite';
import { evaluate, type Rule } from './rules.js';
import type { Asset, AssetType, Reading, Status } from './types.js';

export type Db = DatabaseSync;

export function openDb(path: string): Db {
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS assets (
      id                TEXT PRIMARY KEY,
      type              TEXT NOT NULL,
      lat               REAL NOT NULL,
      lng               REAL NOT NULL,
      fuel_pct          REAL NOT NULL,
      last_service_date TEXT NOT NULL,
      fault_codes       TEXT NOT NULL, -- JSON array
      status            TEXT NOT NULL,
      reasons           TEXT NOT NULL, -- JSON array of rule ids
      updated_at        TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS assets_status ON assets(status);
    CREATE INDEX IF NOT EXISTS assets_type ON assets(type);

    CREATE TABLE IF NOT EXISTS users (
      id            INTEGER PRIMARY KEY,
      username      TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role          TEXT NOT NULL CHECK (role IN ('viewer', 'operator'))
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY, -- sha256 of the bearer token; the token itself is never stored
      user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS audit_log (
      id        INTEGER PRIMARY KEY,
      at        TEXT NOT NULL,
      actor     TEXT NOT NULL,  -- username, or 'system' for scheduled re-evaluation
      action    TEXT NOT NULL,  -- asset.create, asset.update, asset.status, auth.login, ...
      entity_id TEXT,
      before    TEXT,           -- JSON snapshot, null on create
      after     TEXT            -- JSON snapshot
    );
    CREATE INDEX IF NOT EXISTS audit_entity ON audit_log(entity_id);
  `);
  return db;
}

/** Run fn in one transaction so a change and its audit entry are saved together or not at all. */
export function tx<T>(db: Db, fn: () => T): T {
  db.exec('BEGIN');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export function audit(
  db: Db,
  entry: { actor: string; action: string; entityId?: string; before?: unknown; after?: unknown },
): void {
  db.prepare('INSERT INTO audit_log (at, actor, action, entity_id, before, after) VALUES (?, ?, ?, ?, ?, ?)').run(
    new Date().toISOString(),
    entry.actor,
    entry.action,
    entry.entityId ?? null,
    entry.before === undefined ? null : JSON.stringify(entry.before),
    entry.after === undefined ? null : JSON.stringify(entry.after),
  );
}

export interface AuditEntry {
  id: number;
  at: string;
  actor: string;
  action: string;
  entityId: string | null;
  before: unknown;
  after: unknown;
}

export function listAudit(db: Db, filter: { entityId?: string; limit: number }): AuditEntry[] {
  const rows = db
    .prepare(
      `SELECT * FROM audit_log WHERE (:entityId IS NULL OR entity_id = :entityId)
       ORDER BY id DESC LIMIT :limit`,
    )
    .all({ entityId: filter.entityId ?? null, limit: filter.limit }) as Record<string, string | number | null>[];
  return rows.map((r) => ({
    id: r.id as number,
    at: r.at as string,
    actor: r.actor as string,
    action: r.action as string,
    entityId: r.entity_id as string | null,
    before: r.before === null ? null : JSON.parse(r.before as string),
    after: r.after === null ? null : JSON.parse(r.after as string),
  }));
}

interface AssetRow {
  id: string;
  type: AssetType;
  lat: number;
  lng: number;
  fuel_pct: number;
  last_service_date: string;
  fault_codes: string;
  status: Status;
  reasons: string;
  updated_at: string;
}

const toAsset = (r: AssetRow): Asset => ({
  id: r.id,
  type: r.type,
  lat: r.lat,
  lng: r.lng,
  fuelPct: r.fuel_pct,
  lastServiceDate: r.last_service_date,
  faultCodes: JSON.parse(r.fault_codes),
  status: r.status,
  reasons: JSON.parse(r.reasons),
  updatedAt: r.updated_at,
});

export function listAssets(db: Db, filter: { status?: Status; type?: AssetType } = {}): Asset[] {
  const rows = db
    .prepare(
      `SELECT * FROM assets
       WHERE (:status IS NULL OR status = :status) AND (:type IS NULL OR type = :type)
       ORDER BY id`,
    )
    .all({ status: filter.status ?? null, type: filter.type ?? null }) as unknown as AssetRow[];
  return rows.map(toAsset);
}

export function getAsset(db: Db, id: string): Asset | undefined {
  const row = db.prepare('SELECT * FROM assets WHERE id = ?').get(id) as unknown as AssetRow | undefined;
  return row && toAsset(row);
}

/** Insert or replace an asset's reading, with the status the rules give it. */
export function saveAsset(db: Db, reading: Reading, rules: Rule[], now = new Date()): Asset {
  const { status, reasons } = evaluate(reading, rules, now);
  db.prepare(
    `INSERT INTO assets (id, type, lat, lng, fuel_pct, last_service_date, fault_codes, status, reasons, updated_at)
     VALUES (:id, :type, :lat, :lng, :fuelPct, :lastServiceDate, :faultCodes, :status, :reasons, :updatedAt)
     ON CONFLICT(id) DO UPDATE SET
       type = excluded.type, lat = excluded.lat, lng = excluded.lng, fuel_pct = excluded.fuel_pct,
       last_service_date = excluded.last_service_date, fault_codes = excluded.fault_codes,
       status = excluded.status, reasons = excluded.reasons, updated_at = excluded.updated_at`,
  ).run({
    ...reading,
    faultCodes: JSON.stringify(reading.faultCodes),
    status,
    reasons: JSON.stringify(reasons),
    updatedAt: now.toISOString(),
  });
  return getAsset(db, reading.id)!;
}

/**
 * Re-run the rules on every asset. Needed at startup (the rules file may have changed)
 * and periodically (days since service grows with time). Returns how many changed status.
 */
export function recomputeStatuses(db: Db, rules: Rule[], now = new Date()): number {
  const update = db.prepare('UPDATE assets SET status = ?, reasons = ? WHERE id = ?');
  let changed = 0;
  tx(db, () => {
    for (const asset of listAssets(db)) {
      const { status, reasons } = evaluate(asset, rules, now);
      if (status === asset.status && JSON.stringify(reasons) === JSON.stringify(asset.reasons)) continue;
      update.run(status, JSON.stringify(reasons), asset.id);
      audit(db, {
        actor: 'system',
        action: 'asset.status',
        entityId: asset.id,
        before: { status: asset.status, reasons: asset.reasons },
        after: { status, reasons },
      });
      changed++;
    }
  });
  return changed;
}
