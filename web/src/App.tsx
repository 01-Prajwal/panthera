import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  api,
  ApiError,
  ASSET_TYPES,
  getToken,
  STATUSES,
  type Asset,
  type AssetType,
  type RuleInfo,
  type Status,
  type User,
} from './api';
import { AssetForm } from './AssetForm';
import { AssetMap } from './AssetMap';
import { AuditLog } from './AuditLog';
import { Icon, TypeIcon, type IconName } from './icons';
import { Login } from './Login';

type Tab = 'list' | 'map' | 'audit';

export function App() {
  const [user, setUser] = useState<User | null>(null);
  const [checking, setChecking] = useState(Boolean(getToken()));

  // Restore a session from a token left in sessionStorage.
  useEffect(() => {
    if (!getToken()) return;
    api
      .me()
      .then(setUser)
      .catch(() => undefined)
      .finally(() => setChecking(false));
  }, []);

  if (checking) return <div className="splash">Loading…</div>;
  if (!user) return <Login onLogin={setUser} />;
  return (
    <Dashboard
      user={user}
      onLogout={async () => {
        await api.logout();
        setUser(null);
      }}
      onExpired={() => setUser(null)}
    />
  );
}

const SEVERITY: Record<Status, number> = { OK: 0, Warning: 1, Critical: 2 };
const DAY = 86_400_000;

function Dashboard({ user, onLogout, onExpired }: { user: User; onLogout: () => void; onExpired: () => void }) {
  const [assets, setAssets] = useState<Asset[]>([]);
  const [rules, setRules] = useState<RuleInfo[]>([]);
  const [loadedAt, setLoadedAt] = useState<Date | null>(null);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const [status, setStatus] = useState<Status | ''>('');
  const [type, setType] = useState<AssetType | ''>('');
  const [search, setSearch] = useState('');
  const [tab, setTab] = useState<Tab>('list');
  const [editing, setEditing] = useState<Asset | 'new' | null>(null);
  const isOperator = user.role === 'operator';

  const handleError = useCallback(
    (err: unknown) => {
      if (err instanceof ApiError && err.status === 401) onExpired();
      else setError(err instanceof Error ? err.message : String(err));
    },
    [onExpired],
  );

  const load = useCallback(() => {
    api.assets().then((a) => {
      setAssets(a);
      setLoadedAt(new Date());
    }, handleError);
  }, [handleError]);
  useEffect(load, [load]);
  useEffect(() => {
    api.rules().then(setRules, handleError);
  }, [handleError]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(''), 3000);
    return () => clearTimeout(t);
  }, [toast]);

  const counts = useMemo(() => {
    const c: Record<Status, number> = { OK: 0, Warning: 0, Critical: 0 };
    for (const a of assets) c[a.status]++;
    return c;
  }, [assets]);

  // Filtering is client-side: the full list is small. The API also supports ?status=&type=.
  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return assets
      .filter((a) => (!status || a.status === status) && (!type || a.type === type))
      .filter((a) => !q || a.id.toLowerCase().includes(q) || a.faultCodes.some((f) => f.toLowerCase().includes(q)))
      .sort((a, b) => SEVERITY[b.status] - SEVERITY[a.status] || a.id.localeCompare(b.id));
  }, [assets, status, type, search]);

  const tabs: { id: Tab; label: string; icon: IconName }[] = [
    { id: 'list', label: 'Assets', icon: 'list' },
    { id: 'map', label: 'Map', icon: 'map' },
    ...(isOperator ? [{ id: 'audit' as const, label: 'Audit log', icon: 'audit' as const }] : []),
  ];
  const filtered = Boolean(status || type || search);

  return (
    <div className="shell">
      <header className="topbar">
        <div className="brand">
          <span className="logo">
            <Icon name="logo" size={20} />
          </span>
          <div>
            <div className="brand-name">Asset Status</div>
            <div className="brand-sub">Fleet readiness</div>
          </div>
        </div>
        <div className="user">
          <span className="avatar" aria-hidden="true">
            {user.username[0]?.toUpperCase()}
          </span>
          <div className="user-meta">
            <span className="user-name">{user.username}</span>
            <span className={`role-pill ${user.role}`}>{user.role}</span>
          </div>
          <button className="ghost icon-btn" onClick={onLogout} title="Log out" aria-label="Log out">
            <Icon name="logout" />
          </button>
        </div>
      </header>

      <main className="page">
        <div className="page-head">
          <div>
            <h1>Overview</h1>
            <p className="muted">
              {assets.length} assets
              {loadedAt && ` · updated ${loadedAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`}
            </p>
          </div>
          <div className="head-actions">
            <button className="ghost" onClick={load}>
              <Icon name="refresh" size={16} /> Refresh
            </button>
            {isOperator && (
              <button className="primary" onClick={() => setEditing('new')}>
                <Icon name="plus" size={16} /> Add asset
              </button>
            )}
          </div>
        </div>

        <section className="kpis" aria-label="Status summary">
          {STATUSES.slice()
            .reverse()
            .map((s) => {
              const pct = assets.length ? Math.round((counts[s] / assets.length) * 100) : 0;
              return (
                <button
                  key={s}
                  className={`kpi ${s.toLowerCase()} ${status === s ? 'active' : ''}`}
                  onClick={() => setStatus(status === s ? '' : s)}
                  aria-pressed={status === s}
                >
                  <div className="kpi-top">
                    <span className="kpi-label">
                      <span className="dot" /> {s}
                    </span>
                    <span className="kpi-pct">{pct}%</span>
                  </div>
                  <span className="kpi-count">{counts[s]}</span>
                  <span className="kpi-bar">
                    <span style={{ width: `${pct}%` }} />
                  </span>
                  <span className="kpi-hint">{status === s ? 'Showing only these · click to clear' : 'Click to filter'}</span>
                </button>
              );
            })}
        </section>

        <div className="panel">
          <div className="panel-head">
            <nav className="tabs" role="tablist">
              {tabs.map((t) => (
                <button key={t.id} role="tab" aria-selected={tab === t.id} className={tab === t.id ? 'active' : ''} onClick={() => setTab(t.id)}>
                  <Icon name={t.icon} size={16} /> {t.label}
                </button>
              ))}
            </nav>
            {tab !== 'audit' && (
              <div className="filters">
                <div className="search">
                  <Icon name="search" size={16} />
                  <input type="search" placeholder="Search ID or fault code" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search" />
                </div>
                <select value={status} onChange={(e) => setStatus(e.target.value as Status | '')} aria-label="Filter by status">
                  <option value="">All statuses</option>
                  {STATUSES.map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
                <select value={type} onChange={(e) => setType(e.target.value as AssetType | '')} aria-label="Filter by type">
                  <option value="">All types</option>
                  {ASSET_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {t[0]!.toUpperCase() + t.slice(1)}
                    </option>
                  ))}
                </select>
                {filtered && (
                  <button
                    className="link"
                    onClick={() => {
                      setStatus('');
                      setType('');
                      setSearch('');
                    }}
                  >
                    Clear
                  </button>
                )}
              </div>
            )}
          </div>

          {error && (
            <div className="alert" role="alert">
              <span>{error}</span>
              <button className="link" onClick={() => setError('')}>
                Dismiss
              </button>
            </div>
          )}

          {tab !== 'audit' && (
            <p className="result-count muted">
              Showing {visible.length} of {assets.length}
            </p>
          )}
          {tab === 'list' && <AssetTable assets={visible} rules={rules} canEdit={isOperator} onEdit={setEditing} />}
          {tab === 'map' && <AssetMap assets={visible} />}
          {tab === 'audit' && <AuditLog onError={handleError} />}
        </div>
      </main>

      {editing && (
        <AssetForm
          asset={editing === 'new' ? undefined : editing}
          onClose={() => setEditing(null)}
          onSaved={(saved) => {
            setEditing(null);
            setToast(`${saved.id} saved · now ${saved.status}`);
            load();
          }}
        />
      )}
      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
    </div>
  );
}

/** Most severe status among the rules for this metric that fired on the asset; drives cell highlighting. */
function metricLevel(asset: Asset, rules: RuleInfo[], metric: RuleInfo['metric']): Status {
  let level: Status = 'OK';
  for (const r of rules) {
    if (r.metric === metric && asset.reasons.includes(r.id) && SEVERITY[r.status] > SEVERITY[level]) level = r.status;
  }
  return level;
}

function AssetTable({
  assets,
  rules,
  canEdit,
  onEdit,
}: {
  assets: Asset[];
  rules: RuleInfo[];
  canEdit: boolean;
  onEdit: (a: Asset) => void;
}) {
  if (!assets.length)
    return (
      <div className="empty">
        <Icon name="search" size={28} />
        <p>No assets match these filters.</p>
      </div>
    );
  const ruleText = (id: string) => rules.find((r) => r.id === id)?.description ?? id;
  // Show one reason per metric: "fuel below 10%" already implies "fuel below 25%".
  const topReasons = (a: Asset) => {
    const best = new Map<string, RuleInfo>();
    for (const r of rules) {
      if (!a.reasons.includes(r.id)) continue;
      const cur = best.get(r.metric);
      if (!cur || SEVERITY[r.status] > SEVERITY[cur.status]) best.set(r.metric, r);
    }
    return best.size ? [...best.values()].map((r) => r.id) : a.reasons;
  };
  const today = Date.now();

  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Asset</th>
            <th>Status</th>
            <th>Fuel</th>
            <th>Last service</th>
            <th>Faults</th>
            <th>Why</th>
            {canEdit && <th aria-label="Actions" />}
          </tr>
        </thead>
        <tbody>
          {assets.map((a) => {
            const fuel = metricLevel(a, rules, 'fuelPct').toLowerCase();
            const service = metricLevel(a, rules, 'daysSinceService').toLowerCase();
            const days = Math.floor((today - Date.parse(a.lastServiceDate)) / DAY);
            return (
              <tr key={a.id}>
                <td>
                  <div className="asset-cell">
                    <span className={`type-icon ${a.type}`}>
                      <TypeIcon type={a.type} />
                    </span>
                    <div>
                      <div className="asset-id">{a.id}</div>
                      <div className="muted small">{a.type}</div>
                    </div>
                  </div>
                </td>
                <td>
                  <span className={`badge ${a.status.toLowerCase()}`}>
                    <span className="dot" />
                    {a.status}
                  </span>
                </td>
                <td>
                  <div className={`fuel ${fuel}`}>
                    <span className="fuel-track">
                      <span style={{ width: `${a.fuelPct}%` }} />
                    </span>
                    <span className="fuel-num">{a.fuelPct}%</span>
                  </div>
                </td>
                <td>
                  <div className={`service ${service}`}>{days === 0 ? 'Today' : `${days} days ago`}</div>
                  <div className="muted small">{a.lastServiceDate}</div>
                </td>
                <td>
                  {a.faultCodes.length ? (
                    <div className="chips">
                      {a.faultCodes.map((f) => (
                        <span key={f} className="chip fault">
                          {f}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <span className="muted">—</span>
                  )}
                </td>
                <td>
                  {a.reasons.length ? (
                    <ul className="reasons">
                      {topReasons(a).map((r) => (
                        <li key={r}>{ruleText(r)}</li>
                      ))}
                    </ul>
                  ) : (
                    <span className="muted">All checks passed</span>
                  )}
                </td>
                {canEdit && (
                  <td className="actions-cell">
                    <button className="ghost icon-btn" onClick={() => onEdit(a)} title={`Edit ${a.id}`} aria-label={`Edit ${a.id}`}>
                      <Icon name="edit" size={16} />
                    </button>
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
