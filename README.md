# Asset Status Service

Tracks vehicles, generators and radios, and sets each one to **OK**, **Warning** or **Critical** using a configurable rules engine. Built with Node.js, TypeScript, Express, SQLite and React.

- REST API for asset readings, with validation
- Rules engine driven by a JSON file, not hard-coded
- Login with two roles: **viewer** (read only) and **operator** (add and update)
- Audit log of every change: who, what (before and after) and when
- Dashboard with status filter, search, map view and audit log
- 50 synthetic seed assets, unit and API tests, Docker, GitHub Actions CI

**Live demo:** https://panthera-voal.onrender.com (free hosting: the first load after a quiet spell takes about a minute, and demo data resets when the service restarts)

## Run it

### With Docker (recommended)

```bash
docker compose up --build
```

Open http://localhost:3000. The first start seeds 50 assets and two users:

| User       | Password      | Role     |
| ---------- | ------------- | -------- |
| `operator` | `operator123` | operator |
| `viewer`   | `viewer123`   | viewer   |

These are demo passwords. For any shared deployment set `SEED_OPERATOR_PASSWORD` and `SEED_VIEWER_PASSWORD` before the first start. Use `PORT=3100 docker compose up` if port 3000 is taken. Data persists in the `data` volume. `docker compose down -v` deletes it, and the next start seeds again.

### Locally (Node.js 22.13 or later)

```bash
cd server && npm install && npm run seed && npm run dev   # API on :3000
cd web && npm install && npm run dev                      # UI on :5173, proxies /api to :3000
```

### Tests

```bash
cd server && npm test           # rules engine, API, auth, audit, seed: 39 tests
cd server && npm run typecheck  # includes the test files
```

CI (`.github/workflows/ci.yml`) runs typecheck, tests, both builds and a Docker smoke test on every push.

## Configuration

| Variable                 | Default                         | Purpose                                    |
| ------------------------ | ------------------------------- | ------------------------------------------ |
| `PORT`                   | `3000`                          | HTTP port                                  |
| `DB_PATH`                | `assets.db`                     | SQLite file                                |
| `RULES_PATH`             | `rules.json`                    | Rules file                                 |
| `STATIC_DIR`             | unset                           | Built UI to serve (set in Docker)          |
| `TILE_ORIGIN`            | `https://tile.openstreetmap.org`| Map tile origin allowed by the CSP         |
| `VITE_TILE_URL`          | OpenStreetMap                   | Tile URL template, set at UI build time    |
| `SEED_*_PASSWORD`        | demo values                     | Passwords for the seeded users             |

## Rules

Rules live in [`server/rules.json`](server/rules.json) and are validated on startup, so a bad file stops the server with a clear message.

```json
{ "id": "fuel-low", "metric": "fuelPct", "op": "lt", "value": 25, "status": "Warning", "assetTypes": ["vehicle"] }
```

- `metric`: `fuelPct`, `daysSinceService` or `faultCount`
- `op`: `lt`, `lte`, `gt`, `gte` or `eq`
- `status`: `Warning` or `Critical`
- `assetTypes` (optional): limit the rule to some types

Every rule is checked; the asset takes the most severe status that matched, and the ids of all matching rules are stored as `reasons`, so users see _why_. "Service overdue by more than 90 days" is read as more than 90 days since the last service. Statuses are recomputed at startup (the rules may have changed) and hourly (service age grows with time); those changes are audited as `system`.

## API

All routes except `/api/health` and `/api/auth/login` need `Authorization: Bearer <token>`.

| Method | Path                         | Role     | Notes                                    |
| ------ | ---------------------------- | -------- | ---------------------------------------- |
| POST   | `/api/auth/login`            | none     | `{username, password}` gives `{token, user}` |
| POST   | `/api/auth/logout`           | any      | Revokes the token                        |
| GET    | `/api/me`                    | any      | Current user                             |
| GET    | `/api/assets?status=&type=`  | any      | List, optional filters                   |
| GET    | `/api/assets/:id`            | any      |                                          |
| POST   | `/api/assets`                | operator | Create; 409 if the id exists             |
| PUT    | `/api/assets/:id`            | operator | Update a reading; status is re-evaluated |
| GET    | `/api/rules`                 | any      | Loaded rules                             |
| GET    | `/api/audit?entityId=&limit=`| operator | Newest first                             |

Reading body: `{ id, type: "vehicle"|"generator"|"radio", lat, lng, fuelPct, lastServiceDate: "YYYY-MM-DD", faultCodes: string[] }`.

## Security

- Passwords hashed with scrypt and a per-user salt, compared in constant time
- Random 256-bit bearer tokens; only their SHA-256 hash is stored; 8-hour expiry; logout revokes
- Same error and timing for unknown user and wrong password; 5 failed logins in 15 minutes locks the username
- Roles enforced on the server; the UI only hides what the server already refuses
- Every change and its audit entry are written in one transaction; logins and failed logins are audited too
- zod validation on every input, 100 kB body limit, helmet headers with a strict CSP, non-root container

Known limits: the login lockout is in memory (per process); the UI keeps the token in `sessionStorage` (an HttpOnly cookie is the production choice); only the latest reading per asset is kept.

## Architecture note

**Today:** one Node.js process serves the REST API and the built React UI. SQLite (WAL mode) holds assets, users, sessions and the audit log. The rules engine is a pure function `evaluate(reading, rules, now)`, so it is easy to test and to reuse in other services.

### Running fully offline on a customer's servers

- Ship one Docker image as a file (`docker save` / `docker load`) or through the customer's internal registry. All dependencies are inside the image; the app makes no outbound calls.
- The only internet dependency is map tiles. Run a local tile server (for example tileserver-gl with an MBTiles extract of the region), then build the UI with `VITE_TILE_URL` and set `TILE_ORIGIN` to it.
- Data is one SQLite file on a volume: back it up nightly with `sqlite3 .backup` to customer storage. Upgrades are a new image plus schema migrations run on start.
- Point the hosts at the customer's internal NTP server: service-overdue rules depend on a correct clock.
- For customer SSO, add an LDAP/OIDC login against their own directory, mapped to the same two roles.

### Taking data from several source systems

- Add one small **adapter per source** (REST push, CSV/SFTP drop, MQTT telemetry, polling a vendor API). Each maps the source format to the one canonical `Reading` and sends it through the same validation and rules path the API uses.
- A mapping table links each source's asset id to ours, so two systems can report on the same asset.
- Store every raw reading with its `source` and timestamp. Ignore readings older than the latest one already stored, so a late batch cannot overwrite fresh data.
- Invalid records go to a quarantine table with the reason, visible to operators, instead of being dropped silently.
- Sources log in as service accounts with an `ingest` role and API keys, so the audit log shows which system made each change.

### Scaling to 10,000 assets

10,000 assets is small; the reading rate matters more. At one reading per asset per minute that is about 170 writes a second.

- Move from SQLite to **PostgreSQL** (with PostGIS for map queries): a `readings` history table, partitioned by month, and an `asset_state` table with the latest status, indexed by status and type.
- Keep the API stateless (sessions are already in the database; move the login limiter there too) and run several replicas behind a load balancer.
- Put a queue (Redis Streams or NATS) between adapters and the database, so bursts do not block sources.
- Paginate the list API with cursors and filter on the server. On the map, cluster markers and load only the visible area.
- Replace the hourly full re-check with a stored "next status change date" per asset, so only assets crossing a threshold are re-evaluated.
- Push status changes to the dashboard with Server-Sent Events instead of manual reloads.

### Next 4 weeks with 2–3 interns

Each intern owns one area, so pull requests rarely conflict. Work comes as small issues with clear acceptance criteria. I review every pull request, pair with each intern twice a week, and keep a 15-minute daily check-in. "Done" means tests pass, the README is updated, and it was shown in the Friday demo.

| Week | Intern A: backend | Intern B: ingestion | Intern C: frontend |
| ---- | ----------------- | ------------------- | ------------------ |
| 1 | Set up, ship one small fix. Cursor pagination and server-side filters. | Set up, ship one small fix. `readings` history table and endpoint. | Set up, ship one small fix. Playwright tests for login, filters and roles. |
| 2 | PostgreSQL behind the existing data functions, with migrations. | CSV adapter, ID mapping table, quarantine table. | Asset detail page with reading history and audit trail. |
| 3 | `ingest` role and API keys; login limiter in the database. | Second adapter (MQTT or a vendor API) through a queue. | Rules editor for operators, validated and audited. Map clustering. |
| 4 | Load test with 10,000 assets (k6); fix slow queries. | Offline install guide and backup and restore script. | Accessibility pass; live updates with Server-Sent Events. |

With only two interns, C's work moves to A and B in weeks 3–4, and the rules editor and live updates become stretch goals.

## Submission notes

- **Hours spent:** about 30–32 hours
- **AI tools:**

  I independently led the development process, using Claude Code as an AI-powered pair programmer to accelerate implementation. I defined the project requirements, selected the technology stack, architected the development workflow, and broke the build into structured, manageable steps. I guided code generation, carefully reviewed every implementation, and maintained control over technical decisions throughout the process.

  I took ownership of testing and validation, running the application, identifying bugs and inconsistencies through hands-on browser testing, and directing targeted fixes. I also tackled practical challenges, including resolving OpenStreetMap tile-blocking issues and driving significant UI/UX improvements. Beyond development, I independently managed the GitHub repository, configured CI, and handled deployment on Render.

  Most importantly, I didn't simply rely on AI-generated code. I thoroughly reviewed and understood the codebase, its architecture, and implementation decisions, ensuring I can confidently explain, modify, debug, and extend any part of the application independently.
