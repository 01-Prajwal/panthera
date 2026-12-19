export const ASSET_TYPES = ['vehicle', 'generator', 'radio'] as const;
export type AssetType = (typeof ASSET_TYPES)[number];

export const STATUSES = ['OK', 'Warning', 'Critical'] as const;
export type Status = (typeof STATUSES)[number];

/** One reading as sent to the API. */
export interface Reading {
  id: string;
  type: AssetType;
  lat: number;
  lng: number;
  fuelPct: number;
  lastServiceDate: string; // ISO date, YYYY-MM-DD
  faultCodes: string[];
}

/** A stored asset: its latest reading plus the status the rules engine gave it. */
export interface Asset extends Reading {
  status: Status;
  reasons: string[]; // ids of the rules that fired
  updatedAt: string;
}
