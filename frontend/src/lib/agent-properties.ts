export const propertyTypes = {
  HOUSE: "House", APARTMENT_FLAT: "Apartment / flat", DUPLEX: "Duplex", TERRACE: "Terrace",
  LAND: "Land", COMMERCIAL: "Commercial", OFFICE: "Office", SHOP: "Shop",
} as const;

export type PropertyType = keyof typeof propertyTypes;

export const statuses = { DRAFT: "Draft", PENDING_REVIEW: "Pending review", PUBLISHED: "Published", UNDER_OFFER: "Under offer", CLOSED: "Closed", ARCHIVED: "Archived" } as const;

export type PropertyStatus = keyof typeof statuses;

export const states = ["Abia", "Adamawa", "Akwa Ibom", "Anambra", "Bauchi", "Bayelsa", "Benue", "Borno", "Cross River", "Delta", "Ebonyi", "Edo", "Ekiti", "Enugu", "FCT", "Gombe", "Imo", "Jigawa", "Kaduna", "Kano", "Katsina", "Kebbi", "Kogi", "Kwara", "Lagos", "Nasarawa", "Niger", "Ogun", "Ondo", "Osun", "Oyo", "Plateau", "Rivers", "Sokoto", "Taraba", "Yobe", "Zamfara"] as const;

export type PropertyContent = {
  title: string | null;
  description: string | null;
  purpose: "FOR_SALE" | "FOR_RENT" | null;
  propertyType: PropertyType | null;
  priceNaira: string | null;
  negotiable: boolean;
  state: string | null;
  city: string | null;
  neighbourhood: string | null;
  exactAddress: string | null;
  showExactAddress: boolean;
  rentPeriod: "PER_YEAR" | "PER_MONTH" | null;
  bedrooms: number | null;
  bathrooms: number | null;
  toilets: number | null;
  furnishing: "UNFURNISHED" | "SEMI_FURNISHED" | "FURNISHED" | null;
  parkingSpaces: number | null;
  floorAreaSqm: string | null;
  plotSizeSqm: string | null;
  titleDocumentType: string | null;
};

export type FieldError = {
  path: string;
  code: string;
  message: string;
};

export type Amenity = {
  id: string;
  name: string;
  iconKey: string | null;
  isActive: boolean;
};

export type PrivateProperty = {
  id: string;
  reference: string;
  etag: string;
  status: PropertyStatus;
  canPermanentlyDelete: boolean;
  content: PropertyContent;
  amenityIds: string[];
  amenities: Amenity[];
  rejectionReason: string | null;
  updatedAt: string;
  missingRequirements: FieldError[];
  gallery: PrivateImage[];
};

export type PrivateImage = {
  id: string;
  assetId: string;
  url: string;
  width: number;
  height: number;
  position: number;
  isCover: boolean;
  caption: string;
  altText: string;
};

export type Pagination = {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
};

export type Inventory = {
  data: PrivateProperty[];
  pagination: Pagination;
};

export type LifecycleAction = {
  status: PropertyStatus | "ARCHIVED";
  label: string;
  title: string;
  message: string;
  success: string;
};

export function lifecycleActions(property: PrivateProperty): LifecycleAction[] {
  const reference = property.reference;
  const closeLabel = property.content.purpose === "FOR_RENT" ? "Close as Let" : "Close as Sold";
  switch (property.status) {
    case "DRAFT": return [{ status: "ARCHIVED", label: "Archive", title: "Archive draft?", message: `Archive ${reference}? It will leave your property list.`, success: "Draft archived." }];
    case "PENDING_REVIEW": return [{ status: "DRAFT", label: "Withdraw submission", title: "Withdraw submission?", message: `Return ${reference} to your drafts? An administrator will no longer review this submission.`, success: "Submission withdrawn. You can edit the draft again." }];
    case "PUBLISHED": return [
      { status: "UNDER_OFFER", label: "Mark Under Offer", title: "Mark under offer?", message: `Mark ${reference} as Under Offer? It will remain public.`, success: "Property marked Under Offer." },
      { status: "CLOSED", label: closeLabel, title: `${closeLabel}?`, message: `Close ${reference}? It will leave public search.`, success: `Property closed as ${closeLabel === "Close as Let" ? "Let" : "Sold"}.` },
    ];
    case "UNDER_OFFER": return [
      { status: "PUBLISHED", label: "Return to Published", title: "Return to published?", message: `Make ${reference} available again? It will remain public.`, success: "Property returned to Published." },
      { status: "CLOSED", label: closeLabel, title: `${closeLabel}?`, message: `Close ${reference}? It will leave public search.`, success: `Property closed as ${closeLabel === "Close as Let" ? "Let" : "Sold"}.` },
    ];
    case "CLOSED": return [{ status: "ARCHIVED", label: "Archive", title: "Archive closed property?", message: `Archive ${reference}? It will leave your property list while retaining its history.`, success: "Closed property archived." }];
    case "ARCHIVED": return [{ status: "DRAFT", label: "Restore draft", title: "Restore private draft?", message: `Restore ${reference} to your drafts?`, success: "Private draft restored." }];
  }
}

type TextField = Exclude<keyof PropertyContent, "negotiable" | "showExactAddress">;

export type DraftValues = Record<TextField, string> & {
  negotiable: boolean;
  showExactAddress: boolean;
  amenityIds: string[];
};

export const emptyDraft: DraftValues = {
  title: "", description: "", purpose: "", propertyType: "", priceNaira: "", negotiable: false,
  state: "", city: "", neighbourhood: "", exactAddress: "", showExactAddress: true,
  rentPeriod: "", bedrooms: "", bathrooms: "", toilets: "", furnishing: "", parkingSpaces: "",
  floorAreaSqm: "", plotSizeSqm: "", titleDocumentType: "", amenityIds: [],
};

export function isResidential(type: string) { return ["HOUSE", "APARTMENT_FLAT", "DUPLEX", "TERRACE"].includes(type); }

export function applicableFields(type: string): TextField[] {
  if (isResidential(type))
    return ["bedrooms", "bathrooms", "toilets", "furnishing", "parkingSpaces", "floorAreaSqm"];
  if (type === "LAND")
    return ["plotSizeSqm", "titleDocumentType"];
  return ["COMMERCIAL", "OFFICE", "SHOP"].includes(type) ? ["floorAreaSqm", "parkingSpaces"] : [];
}

const detailFields: TextField[] = ["bedrooms", "bathrooms", "toilets", "furnishing", "parkingSpaces", "floorAreaSqm", "plotSizeSqm", "titleDocumentType"];

export function changePropertyType(values: DraftValues, propertyType: string): DraftValues {
  const next = { ...values, propertyType };
  for (const field of detailFields)
    if (!applicableFields(propertyType).includes(field))
      next[field] = "";
  return next;
}

export function draftFromProperty(property: PrivateProperty): DraftValues {
  const values = { ...emptyDraft, amenityIds: [...property.amenityIds] };
  for (const key of Object.keys(emptyDraft) as (keyof DraftValues)[]) {
    if (key === "amenityIds")
      continue;
    if (key === "negotiable" || key === "showExactAddress")
      values[key] = property.content[key];
    else
      values[key] = property.content[key] == null ? "" : String(property.content[key]);
  }
  return values;
}

// Blank content is explicitly null so manual editing can clear previously saved fields.
export function draftPayload(values: DraftValues): {
  content: PropertyContent;
  amenityIds: string[];
} {
  const normalized = changePropertyType(values, values.propertyType);
  if (normalized.purpose !== "FOR_RENT")
    normalized.rentPeriod = "";
  const content = Object.fromEntries(Object.keys(emptyDraft).filter(key => key !== "amenityIds").map(key => {
    const value = normalized[key as keyof DraftValues];
    return [key, typeof value === "string" ? value.trim() || null : value];
  })) as PropertyContent;
  for (const key of ["bedrooms", "bathrooms", "toilets", "parkingSpaces"] as const)
    content[key] = normalized[key] === "" ? null : Number(normalized[key]);
  return { content, amenityIds: [...values.amenityIds] };
}

export function draftFingerprint(values: DraftValues): string {
  const payload = draftPayload(values);
  return JSON.stringify({
    content: payload.content,
    amenityIds: [...payload.amenityIds].sort(),
  });
}

export function hasMeaningfulDraftContent(values: DraftValues): boolean {
  const { content, amenityIds } = draftPayload(values);
  return amenityIds.length > 0 || Object.entries(content).some(([key, value]) =>
    key !== "negotiable" && key !== "showExactAddress" && value !== null);
}

export function validateDraft(values: DraftValues): Record<string, string> {
  const errors: Record<string, string> = {};
  const { content } = draftPayload(values);
  const bounds = { title: [1, 120], description: [1, 5000], city: [1, 120], neighbourhood: [1, 120], exactAddress: [1, 300], titleDocumentType: [1, 120] } as const;
  for (const [key, [min, max]] of Object.entries(bounds)) {
    const value = content[key as keyof typeof bounds];
    if (value && (value.length < min || value.length > max))
      errors[key] = `Use ${min}–${max.toLocaleString()} characters, or leave blank for now.`;
    if (value && /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value))
      errors[key] = "Remove unsupported control characters.";
  }
  if (content.priceNaira && (!/^[1-9]\d{0,18}$/.test(content.priceNaira) || BigInt(content.priceNaira) > BigInt("9223372036854775807")))
    errors.priceNaira = "Enter a positive whole-naira amount up to 9,223,372,036,854,775,807, without commas.";
  for (const key of ["bedrooms", "bathrooms", "toilets", "parkingSpaces"] as const) {
    if (content[key] !== null && (!/^\d+$/.test(values[key]) || !Number.isInteger(content[key]) || content[key]! < 0 || content[key]! > (key === "parkingSpaces" ? 2147483647 : 20)))
      errors[key] = key === "parkingSpaces" ? "Enter a whole number from 0 to 2,147,483,647." : "Enter a whole number from 0 to 20.";
  }
  for (const key of ["floorAreaSqm", "plotSizeSqm"] as const) {
    const value = content[key];
    if (value && (!/^\d{1,10}(\.\d{1,2})?$/.test(value) || Number(value) <= 0 || Number(value) > 9999999999.99))
      errors[key] = "Enter an area greater than 0, up to 9,999,999,999.99 m², with at most two decimal places.";
  }
  return errors;
}

export function propertyQuery(input: Record<string, string | string[] | undefined>): string {
  const query = new URLSearchParams({ page: "1", pageSize: "20", sort: "updated_desc" });
  if (typeof input.page === "string" && /^[1-9]\d{0,6}$/.test(input.page) && Number(input.page) <= 1000000)
    query.set("page", input.page);
  if (typeof input.status === "string" && Object.hasOwn(statuses, input.status))
    query.set("status", input.status);
  if (input.rejectedOnly === "true")
    query.set("rejectedOnly", "true");
  if (input.sort === "created_desc")
    query.set("sort", "created_desc");
  return query.toString();
}

export function propertyPrice(content: PropertyContent): string {
  if (!content.priceNaira)
    return "Price not set";
  const price = `₦${BigInt(content.priceNaira).toLocaleString("en-NG")}`;
  return price + (content.purpose === "FOR_RENT" ? content.rentPeriod === "PER_MONTH" ? " / month" : content.rentPeriod === "PER_YEAR" ? " / year" : " / period not set" : "");
}
