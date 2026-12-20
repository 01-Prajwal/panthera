import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, ApiError, ASSET_TYPES, getToken, STATUSES, type Asset, type AssetType, type Status, type User } from './api';
import { AssetForm } from './AssetForm';
import { AssetMap } from './AssetMap';
import { AuditLog } from './AuditLog';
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

  if (checking) return <p className="center">Loading…</p>;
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

function Dashboard({ user, onLogout, onExpired }: { user: User; onLogout: () => void; onExpired: () => void }) {
  const [assets, setAssets] = useState<Asset[]>([]);
  const [error, setError] = useState('');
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
    api.assets().then(setAssets, handleError);
  }, [handleError]);
  useEffect(load, [load]);

  const counts = useMemo(() => {
    const c: Record<Status, number> = { OK: 0, Warning: 0, Critical: 0 };
    for (const a of assets) c[a.status]++;
    return c;
  }, [assets]);

  // Filtering is client-side: the full list is small. The API also supports ?status=&type=.
  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    const order: Record<Status, number> = { Critical: 0, Warning: 1, OK: 2 };
    return assets
      .filter((a) => (!status || a.status === status) && (!type || a.type === type))
      .filter((a) => !q || a.id.toLowerCase().includes(q) || a.faultCodes.some((f) => f.toLowerCase().includes(q)))
      .sort((a, b) => order[a.status] - order[b.status] || a.id.localeCompare(b.id));
  }, [assets, status, type, search]);

  return (
    <div className="page">
      <header>
        <h1>Asset Status</h1>
        <span className="who">
          {user.username} <span className="role">{user.role}</span>
          <button onClick={onLogout}>Log out</button>
        </span>
      </header>

      <section className="summary" aria-label="Status summary">
        {STATUSES.map((s) => (
          <button
            key={s}
            className={`card ${s.toLowerCase()} ${status === s ? 'active' : ''}`}
            onClick={() => setStatus(status === s ? '' : s)}
            aria-pressed={status === s}
          >
            <span className="count">{counts[s]}</span>
            <span>{s}</span>
          </button>
        ))}
      </section>

      <div className="toolbar">
        <nav role="tablist">
          {(['list', 'map', ...(isOperator ? ['audit'] : [])] as Tab[]).map((t) => (
            <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? 'active' : ''} onClick={() => setTab(t)}>
              {t === 'list' ? 'List' : t === 'map' ? 'Map' : 'Audit log'}
            </button>
          ))}
        </nav>
        {tab !== 'audit' && (
          <div className="filters">
            <label>
              Status
              <select value={status} onChange={(e) => setStatus(e.target.value as Status | '')}>
                <option value="">All</option>
                {STATUSES.map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </label>
            <label>
              Type
              <select value={type} onChange={(e) => setType(e.target.value as AssetType | '')}>
                <option value="">All</option>
                {ASSET_TYPES.map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
            </label>
            <input type="search" placeholder="Search id or fault code" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search" />
            {isOperator && <button className="primary" onClick={() => setEditing('new')}>Add asset</button>}
          </div>
        )}
      </div>

      {error && (
        <p className="error" role="alert">
          {error} <button onClick={() => setError('')}>Dismiss</button>
        </p>
      )}

      {tab === 'list' && <AssetTable assets={visible} canEdit={isOperator} onEdit={setEditing} />}
      {tab === 'map' && <AssetMap assets={visible} />}
      {tab === 'audit' && <AuditLog onError={handleError} />}

      {editing && (
        <AssetForm
          asset={editing === 'new' ? undefined : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            load();
          }}
        />
      )}
    </div>
  );
}

function AssetTable({ assets, canEdit, onEdit }: { assets: Asset[]; canEdit: boolean; onEdit: (a: Asset) => void }) {
  if (!assets.length) return <p className="empty">No assets match the filter.</p>;
  return (
    <table>
      <thead>
        <tr>
          <th>Status</th>
          <th>ID</th>
          <th>Type</th>
          <th>Fuel</th>
          <th>Last service</th>
          <th>Faults</th>
          <th>Why</th>
          {canEdit && <th aria-label="Actions" />}
        </tr>
      </thead>
      <tbody>
        {assets.map((a) => (
          <tr key={a.id}>
            <td>
              <span className={`badge ${a.status.toLowerCase()}`}>{a.status}</span>
            </td>
            <td className="mono">{a.id}</td>
            <td>{a.type}</td>
            <td>{a.fuelPct}%</td>
            <td>{a.lastServiceDate}</td>
            <td className="mono">{a.faultCodes.join(', ') || '—'}</td>
            <td className="reasons">{a.reasons.join(', ') || '—'}</td>
            {canEdit && (
              <td>
                <button onClick={() => onEdit(a)}>Edit</button>
              </td>
            )}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
