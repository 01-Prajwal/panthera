import { CircleMarker, MapContainer, Popup, TileLayer } from 'react-leaflet';
import type { Asset, Status } from './api';

const COLORS: Record<Status, string> = { OK: '#2e7d32', Warning: '#b26a00', Critical: '#c62828' };

// Tiles URL is configurable so an offline install can point at its own tile server.
const TILE_URL = import.meta.env.VITE_TILE_URL ?? 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';

export function AssetMap({ assets }: { assets: Asset[] }) {
  return (
    <MapContainer center={[20.5, 77]} zoom={5} className="map">
      <TileLayer url={TILE_URL} attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' />
      {assets.map((a) => (
        <CircleMarker
          key={a.id}
          center={[a.lat, a.lng]}
          radius={7}
          pathOptions={{ color: COLORS[a.status], fillColor: COLORS[a.status], fillOpacity: 0.8 }}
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
  );
}
