import { useEffect, useState, type FormEvent } from 'react';
import { api, ASSET_TYPES, type Asset, type AssetType } from './api';

export function AssetForm({ asset, onClose, onSaved }: { asset?: Asset; onClose: () => void; onSaved: (saved: Asset) => void }) {
  const isNew = !asset;
  const [form, setForm] = useState({
    id: asset?.id ?? '',
    type: asset?.type ?? ('vehicle' as AssetType),
    lat: String(asset?.lat ?? ''),
    lng: String(asset?.lng ?? ''),
    fuelPct: String(asset?.fuelPct ?? ''),
    lastServiceDate: asset?.lastServiceDate ?? new Date().toISOString().slice(0, 10),
    faultCodes: asset?.faultCodes.join(', ') ?? '',
  });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const set = (key: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value });

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    const reading = {
      id: form.id.trim(),
      type: form.type,
      lat: Number(form.lat),
      lng: Number(form.lng),
      fuelPct: Number(form.fuelPct),
      lastServiceDate: form.lastServiceDate,
      faultCodes: form.faultCodes.split(',').map((s) => s.trim()).filter(Boolean),
    };
    try {
      onSaved(await (isNew ? api.create(reading) : api.update(reading)));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="overlay" onClick={onClose}>
      <form className="dialog" role="dialog" aria-modal="true" onSubmit={submit} onClick={(e) => e.stopPropagation()} aria-label={isNew ? 'Add asset' : 'Edit asset'}>
        <div className="dialog-head">
          <h2>{isNew ? 'Add asset' : `Edit ${asset.id}`}</h2>
          <p className="muted small">Status is recalculated by the rules engine when you save.</p>
        </div>
        {isNew && (
          <label>
            ID
            <input value={form.id} onChange={set('id')} required pattern="[A-Za-z0-9_\-]{1,64}" autoFocus />
          </label>
        )}
        <label>
          Type
          <select value={form.type} onChange={set('type')}>
            {ASSET_TYPES.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
        </label>
        <div className="row">
          <label>
            Latitude
            <input type="number" step="any" min={-90} max={90} value={form.lat} onChange={set('lat')} required />
          </label>
          <label>
            Longitude
            <input type="number" step="any" min={-180} max={180} value={form.lng} onChange={set('lng')} required />
          </label>
        </div>
        <div className="row">
          <label>
            Fuel %
            <input type="number" step="any" min={0} max={100} value={form.fuelPct} onChange={set('fuelPct')} required />
          </label>
          <label>
            Last service
            <input type="date" value={form.lastServiceDate} onChange={set('lastServiceDate')} required />
          </label>
        </div>
        <label>
          Fault codes (comma separated)
          <input value={form.faultCodes} onChange={set('faultCodes')} placeholder="E101, BATT_LOW" />
        </label>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <div className="actions">
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button className="primary" disabled={busy}>
            {busy ? 'Saving…' : 'Save'}
          </button>
        </div>
      </form>
    </div>
  );
}
