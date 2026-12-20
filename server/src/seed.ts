import { pathToFileURL } from 'node:url';
import { createUser } from './auth.js';
import { audit, openDb, saveAsset, tx } from './db.js';
import { loadRules } from './rules.js';
import { ASSET_TYPES, type Reading } from './types.js';

/** Small seeded PRNG so the demo data is the same on every run. */
function mulberry32(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Made-up depots; assets are scattered within ~20 km of one.
const DEPOTS = [
  { lat: 18.52, lng: 73.86 },
  { lat: 19.08, lng: 72.88 },
  { lat: 12.97, lng: 77.59 },
  { lat: 28.61, lng: 77.21 },
  { lat: 17.39, lng: 78.49 },
];
const FAULTS = ['E101', 'E204', 'P0300', 'BATT_LOW', 'TEMP_HIGH', 'GPS_LOST', 'OIL_PRESS'];
const PREFIX = { vehicle: 'VEH', generator: 'GEN', radio: 'RAD' } as const;

export function generateAssets(count: number, seed = 42, today = new Date()): Reading[] {
  const rand = mulberry32(seed);
  const pick = <T>(items: readonly T[]) => items[Math.floor(rand() * items.length)]!;
  const round = (n: number, dp: number) => Math.round(n * 10 ** dp) / 10 ** dp;
  const counters = { vehicle: 0, generator: 0, radio: 0 };

  return Array.from({ length: count }, () => {
    const type = pick(ASSET_TYPES);
    const depot = pick(DEPOTS);
    // Most assets healthy; a minority low on fuel, overdue for service or faulted.
    const fuelPct = rand() < 0.75 ? 30 + rand() * 70 : rand() * 30;
    const daysAgo = rand() < 0.8 ? Math.floor(rand() * 85) : 91 + Math.floor(rand() * 120);
    const serviced = new Date(today.getTime() - daysAgo * 86_400_000);
    return {
      id: `${PREFIX[type]}-${String(++counters[type]).padStart(3, '0')}`,
      type,
      lat: round(depot.lat + (rand() - 0.5) * 0.36, 5),
      lng: round(depot.lng + (rand() - 0.5) * 0.36, 5),
      fuelPct: round(fuelPct, 1),
      lastServiceDate: serviced.toISOString().slice(0, 10),
      faultCodes: rand() < 0.12 ? [pick(FAULTS)] : [],
    };
  });
}

function main() {
  const db = openDb(process.env.DB_PATH ?? 'assets.db');
  const rules = loadRules(process.env.RULES_PATH ?? 'rules.json');

  // Demo passwords; override with env vars for any shared deployment.
  createUser(db, 'operator', process.env.SEED_OPERATOR_PASSWORD ?? 'operator123', 'operator');
  createUser(db, 'viewer', process.env.SEED_VIEWER_PASSWORD ?? 'viewer123', 'viewer');

  const assets = generateAssets(Number(process.env.SEED_COUNT ?? 50));
  tx(db, () => {
    for (const reading of assets) {
      const after = saveAsset(db, reading, rules);
      audit(db, { actor: 'seed', action: 'asset.seed', entityId: reading.id, after });
    }
  });
  console.log(`Seeded ${assets.length} assets and users 'operator', 'viewer'`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main();
