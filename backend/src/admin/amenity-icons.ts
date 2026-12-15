export const amenityIconKeys = [
  "water", "power", "gate", "fence", "shield", "cooling", "pool",
  "gym", "camera", "parking", "home", "kitchen", "service",
] as const;

export const initialAmenityIcons: Record<string, typeof amenityIconKeys[number]> = {
  "Water supply": "water",
  "Prepaid meter": "power",
  "Gated estate": "gate",
  "Perimeter fence": "fence",
  Security: "shield",
  Borehole: "water",
  Generator: "power",
  "Air conditioning": "cooling",
  "Swimming pool": "pool",
  Gym: "gym",
  CCTV: "camera",
  Parking: "parking",
  "Boys' quarters": "home",
  "Fitted kitchen": "kitchen",
  "Serviced property": "service",
};
