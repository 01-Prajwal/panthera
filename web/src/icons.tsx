import type { AssetType } from './api';

// Inline SVG icons: no icon font or CDN, so the UI works offline.
const paths = {
  vehicle: 'M3 13l2-6h14l2 6v5h-2a2 2 0 1 1-4 0H9a2 2 0 1 1-4 0H3v-5zm3.5-1h11l-1.2-3.5H7.7L6.5 12z',
  generator: 'M13 2L4 14h7l-1 8 9-12h-7l1-8z',
  radio: 'M5 8h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2zm2-5l9 4M8 13a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5zm6 1h4m-4 3h4',
  list: 'M4 6h16M4 12h16M4 18h16',
  map: 'M9 4L3 6v14l6-2 6 2 6-2V4l-6 2-6-2zm0 0v14m6-12v14',
  audit: 'M9 4h6l1 2h3v15H5V6h3l1-2zm-1 8h8m-8 4h5',
  plus: 'M12 5v14M5 12h14',
  refresh: 'M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7',
  logout: 'M15 4h4v16h-4M10 8l-4 4 4 4M6 12h11',
  edit: 'M4 20h4L19 9l-4-4L4 16v4z',
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zm9 16l-4-4',
  logo: 'M12 2l8 4.5v9L12 20l-8-4.5v-9L12 2zm0 5v8m-4-6l4 2 4-2',
};

export type IconName = keyof typeof paths;

export function Icon({ name, size = 18, className }: { name: IconName; size?: number; className?: string }) {
  const filled = name === 'vehicle' || name === 'generator';
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      className={className}
      aria-hidden="true"
      fill={filled ? 'currentColor' : 'none'}
      stroke={filled ? 'none' : 'currentColor'}
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[name]} />
    </svg>
  );
}

export const TypeIcon = ({ type }: { type: AssetType }) => <Icon name={type} size={16} />;
