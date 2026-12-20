import { useEffect, useState } from 'react';
import { api, type AuditEntry } from './api';

const FIELDS = ['type', 'lat', 'lng', 'fuelPct', 'lastServiceDate', 'faultCodes', 'status'] as const;

/** Lists the fields that differ between before and after, e.g. "fuelPct: 60 → 5". */
function describe(e: AuditEntry): string {
  if (!e.before || !e.after) return e.after?.status ? `status ${e.after.status}` : '';
  return FIELDS.filter((f) => JSON.stringify(e.before![f]) !== JSON.stringify(e.after![f]))
    .map((f) => `${f}: ${JSON.stringify(e.before![f])} → ${JSON.stringify(e.after![f])}`)
    .join('; ');
}

export function AuditLog({ onError }: { onError: (err: unknown) => void }) {
  const [entries, setEntries] = useState<AuditEntry[] | null>(null);
  useEffect(() => {
    api.audit().then(setEntries, onError);
  }, [onError]);

  if (!entries) return <p className="empty">Loading…</p>;
  return (
    <table>
      <thead>
        <tr>
          <th>When</th>
          <th>Who</th>
          <th>Action</th>
          <th>Asset</th>
          <th>Change</th>
        </tr>
      </thead>
      <tbody>
        {entries.map((e) => (
          <tr key={e.id}>
            <td>{new Date(e.at).toLocaleString()}</td>
            <td>{e.actor}</td>
            <td className="mono">{e.action}</td>
            <td className="mono">{e.entityId ?? '—'}</td>
            <td className="reasons">{describe(e) || '—'}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
