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
  `);
  return db;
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
  db.exec('BEGIN');
  try {
    for (const asset of listAssets(db)) {
      const { status, reasons } = evaluate(asset, rules, now);
      if (status === asset.status && JSON.stringify(reasons) === JSON.stringify(asset.reasons)) continue;
      update.run(status, JSON.stringify(reasons), asset.id);
      changed++;
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  return changed;
}
