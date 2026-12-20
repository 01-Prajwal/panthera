import { createApp } from './app.js';
import { openDb, recomputeStatuses } from './db.js';
import { loadRules } from './rules.js';

const PORT = Number(process.env.PORT ?? 3000);
const DB_PATH = process.env.DB_PATH ?? 'assets.db';
const RULES_PATH = process.env.RULES_PATH ?? 'rules.json';

const rules = loadRules(RULES_PATH);
const db = openDb(DB_PATH);

const changed = recomputeStatuses(db, rules);
console.log(`Loaded ${rules.length} rules; ${changed} asset statuses updated`);
// Days since service grows over time, so statuses can change with no new reading.
setInterval(() => recomputeStatuses(db, rules), 60 * 60 * 1000).unref();

createApp({ db, rules, staticDir: process.env.STATIC_DIR, tileOrigin: process.env.TILE_ORIGIN }).listen(PORT, () => console.log(`API on http://localhost:${PORT}`));
