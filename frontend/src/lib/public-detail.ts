import { contactPhoneNumber } from "./public-contact";
import { formatPropertyLocation } from "./property-location";

export type PublicImage = {
  id: string;
  url: string;
  width: number;
  height: number;
  position: number;
  isCover: boolean;
  caption: string;
  altText: string;
};

export type PublicListing = {
  id: string;
  slug: string;
  reference: string;
  title: string;
  description: string;
  purpose: "FOR_SALE" | "FOR_RENT";
  propertyType: string;
  priceNaira: string;
  rentPeriod: "PER_MONTH" | "PER_YEAR" | null;
  negotiable: boolean;
  state: string;
  city: string;
  neighbourhood: string;
  exactAddress?: string | null;
  titleDocumentType?: string | null;
  bedrooms?: number | null;
  bathrooms?: number | null;
  toilets?: number | null;
  furnishing?: string | null;
  parkingSpaces?: number | null;
  floorAreaSqm?: string | null;
  plotSizeSqm?: string | null;
  status: "PUBLISHED" | "UNDER_OFFER";
  verified: boolean;
  featured: boolean;
  publishedAt: string;
  coverImage: PublicImage;
  images: PublicImage[];
  amenities: {
    id: string;
    name: string;
    iconKey: string | null;
  }[];
  agent: {
    name: string;
    phone: string;
    photoUrl: string | null;
    biography: string | null;
  };
  viewCount: string;
  conceptNotice: string;
};

export type PublicDetail = PublicListing | {
  availability: "UNAVAILABLE";
  noindex: true;
  message: string;
};

export function isPublicListing(value: PublicDetail): value is PublicListing { return "slug" in value; }

export function listingPrice(listing: Pick<PublicListing, "priceNaira" | "rentPeriod">) {
  const amount = new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", maximumFractionDigits: 0 }).format(BigInt(listing.priceNaira));
  return `${amount}${listing.rentPeriod === "PER_MONTH" ? " / month" : listing.rentPeriod === "PER_YEAR" ? " / year" : ""}`;
}

export function formatArea(value: string) {
  const [whole, fraction] = value.split(".");
  return `${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}${fraction ? `.${fraction}` : ""} m²`;
}

export function whatsappHref(phone: string | null | undefined, title: string, url: string) {
  const number = contactPhoneNumber(phone);
  if (!number)
    return null;
  return `https://wa.me/${number}?text=${encodeURIComponent(`Hello, I am interested in ${title}: ${url}`)}`;
}

export function listingDescription(listing: Pick<PublicListing, "description" | "title" | "city" | "state">) {
  const summary = listing.description.replace(/\s+/g, " ").trim();
  return `${(summary || `${listing.title} in ${formatPropertyLocation(listing.city, listing.state)}.`).slice(0, 155)} Concept project: listings are fictional.`;
}

export function socialCoverUrl(source: string) {
  try {
    const url = new URL(source);
    if (url.protocol === "https:" && url.hostname === "res.cloudinary.com" && url.pathname.includes("/image/upload/")) {
      url.pathname = url.pathname.replace("/image/upload/", "/image/upload/c_fill,g_auto,w_1200,h_630/");
      return url.toString();
    }
  } catch { /* Preserve the server-provided cover URL when it cannot be transformed. */ }
  return source;
}
