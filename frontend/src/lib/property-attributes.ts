export type PropertyAttributeInput = {
  propertyType: string | null;
  bedrooms?: number | null;
  bathrooms?: number | null;
  toilets?: number | null;
  parkingSpaces?: number | null;
  floorAreaSqm?: string | null;
  plotSizeSqm?: string | null;
};

export type PropertyAttribute = {
  key: "bed" | "bath" | "toilet" | "parking" | "area" | "plot";
  label: string;
  value: string;
  short: string;
};

const residential = new Set(["HOUSE", "APARTMENT_FLAT", "APARTMENT", "DUPLEX", "TERRACE"]);

function area(value: string | null | undefined) {
  if (!value)
    return null;
  const [whole, fraction] = value.split(".");
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${grouped}${fraction ? `.${fraction}` : ""} m²`;
}

export function propertyAttributes(property: PropertyAttributeInput): PropertyAttribute[] {
  const attributes: PropertyAttribute[] = [];
  const add = (key: PropertyAttribute["key"], label: string, value: number | string | null | undefined, short: string) => {
    if (value !== null && value !== undefined && value !== "")
      attributes.push({ key, label, value: String(value), short });
  };
  if (property.propertyType === "LAND") {
    add("plot", "Plot size", area(property.plotSizeSqm), "plot");
  } else if (property.propertyType && residential.has(property.propertyType)) {
    add("bed", "Bedrooms", property.bedrooms, "beds");
    add("bath", "Bathrooms", property.bathrooms, "baths");
    add("area", "Floor area", area(property.floorAreaSqm), "");
    add("parking", "Parking spaces", property.parkingSpaces, "parking");
    add("toilet", "Toilets", property.toilets, "toilets");
  } else if (["COMMERCIAL", "OFFICE", "SHOP"].includes(property.propertyType ?? "")) {
    add("area", "Floor area", area(property.floorAreaSqm), "");
    add("parking", "Parking spaces", property.parkingSpaces, "parking");
  }
  return attributes;
}
