import type { ReactNode } from "react";

export const amenityIconOptions = [
  { key: "water", label: "Water" }, { key: "power", label: "Power" },
  { key: "gate", label: "Gate" }, { key: "fence", label: "Fence" },
  { key: "shield", label: "Security" }, { key: "cooling", label: "Cooling" },
  { key: "pool", label: "Pool" }, { key: "gym", label: "Gym" },
  { key: "camera", label: "Camera" }, { key: "parking", label: "Parking" },
  { key: "home", label: "Home" }, { key: "kitchen", label: "Kitchen" },
  { key: "service", label: "Service" },
] as const;

export type AmenityIconKey = typeof amenityIconOptions[number]["key"];
export type PropertyIconKey = "bed" | "bath" | "toilet" | "area" | "plot" | "parking";
type IconKey = AmenityIconKey | PropertyIconKey | "feature";

const artwork: Record<IconKey, ReactNode> = {
  bed: <><path d="M3 19V8m18 11V8M3 15h18M5 15v-4h14v4M6 11V8h5v3m2 0V8h5v3" /></>,
  bath: <><path d="M3 12h18M5 12v3a6 6 0 0 0 6 6h2a6 6 0 0 0 6-6v-3M7 12V6a3 3 0 0 1 6 0" /><path d="M11 7h4" /></>,
  toilet: <><path d="M5 4h10v7H5zM7 11v3a5 5 0 0 0 10 0v-3M12 19v2m-3 0h6" /></>,
  area: <><path d="M4 10V4h6M14 4h6v6M20 14v6h-6M10 20H4v-6M4 4l6 6m10-6-6 6m6 10-6-6M4 20l6-6" /></>,
  plot: <><path d="m3 7 9-4 9 4v10l-9 4-9-4V7Zm9-4v18M3 7l9 4 9-4" /></>,
  parking: <><path d="M5 20V4h7a5 5 0 0 1 0 10H5m0 0h7" /></>,
  water: <><path d="M12 3c-2.8 4-6 7.6-6 11a6 6 0 0 0 12 0c0-3.4-3.2-7-6-11Z" /></>,
  power: <><path d="m13 2-8 11h6l-1 9 9-12h-6l1-8Z" /></>,
  gate: <><path d="M3 21V8l9-5 9 5v13M7 21V10l5-3 5 3v11M12 7v14" /></>,
  fence: <><path d="M3 21V5l3-2 3 2v16M15 21V5l3-2 3 2v16M3 10h18M3 16h18" /></>,
  shield: <><path d="m12 2 8 3v6c0 5-3 8-8 11-5-3-8-6-8-11V5l8-3Zm-4 9 3 3 5-5" /></>,
  cooling: <><path d="M12 2v20M4 7l16 10M20 7 4 17M9 5l3 3 3-3M9 19l3-3 3 3" /></>,
  pool: <><path d="M3 16c2 0 2-2 4-2s2 2 4 2 2-2 4-2 2 2 4 2 2-2 4-2M3 21c2 0 2-2 4-2s2 2 4 2 2-2 4-2 2 2 4 2 2-2 4-2M8 12V5a2 2 0 0 1 4 0m2 7V5a2 2 0 0 1 4 0M8 9h6" /></>,
  gym: <><path d="M2 9v6m3-8v10m3-9v8m8-8v8m3-9v10m3-8v6M8 12h8" /></>,
  camera: <><rect x="3" y="5" width="18" height="14" rx="2" /><circle cx="12" cy="12" r="3" /><path d="M7 5V3h4" /></>,
  home: <><path d="m3 10 9-7 9 7v11H3V10Zm6 11v-7h6v7" /></>,
  kitchen: <><path d="M4 3v7a3 3 0 0 0 6 0V3M7 3v18m10-18c-3 3-4 6-4 10h4v8m0-18v18" /></>,
  service: <><path d="m12 2 2.2 6.8L21 11l-6.8 2.2L12 20l-2.2-6.8L3 11l6.8-2.2L12 2Zm7 16 1 2 2 1-2 1" /></>,
  feature: <><circle cx="12" cy="12" r="9" /><path d="M12 7v10m-5-5h10" /></>,
};

export function amenityIconKey(value: string | null | undefined): IconKey {
  return amenityIconOptions.some(option => option.key === value) ? value as AmenityIconKey : "feature";
}

export function OutlineIcon({ name, className = "" }: {
  name: IconKey;
  className?: string;
}) {
  return <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
    {artwork[name]}
  </svg>;
}
