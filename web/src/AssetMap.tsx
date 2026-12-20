import { CircleMarker, MapContainer, Popup, TileLayer } from 'react-leaflet';
import type { Asset, Status } from './api';

const COLORS: Record<Status, string> = { OK: '#16a34a', Warning: '#d97706', Critical: '#dc2626' };

// Tiles URL is configurable so an offline install can point at its own tile server.
const TILE_URL = import.meta.env.VITE_TILE_URL ?? 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';

export function AssetMap({ assets }: { assets: Asset[] }) {
  return (
    <div className="map-wrap">
    <MapContainer
      // Fit the assets on first render; fall back to a wide view when none match.
      {...(assets.length
        ? { bounds: assets.map((a) => [a.lat, a.lng] as [number, number]), boundsOptions: { padding: [40, 40] as [number, number] } }
        : { center: [20.5, 77] as [number, number], zoom: 5 })}
      className="map"
    >
      <TileLayer url={TILE_URL} attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' />
      {assets.map((a) => (
        <CircleMarker
          key={a.id}
          center={[a.lat, a.lng]}
          radius={a.status === 'OK' ? 6 : 8}
          pathOptions={{ color: '#fff', weight: 2, fillColor: COLORS[a.status], fillOpacity: 0.95 }}
        >
          <Popup>
            <strong>{a.id}</strong> ({a.type})
            <br />
            {a.status}
            {a.reasons.length > 0 && ` — ${a.reasons.join(', ')}`}
            <br />
            Fuel {a.fuelPct}% · serviced {a.lastServiceDate}
          </Popup>
        </CircleMarker>
      ))}
    </MapContainer>
      <div className="legend" aria-label="Legend">
        {(Object.keys(COLORS) as Status[]).map((s) => (
          <span key={s}>
            <i style={{ background: COLORS[s] }} /> {s}
          </span>
        ))}
      </div>
    </div>
  );
}
