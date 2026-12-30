import Image from "next/image";
import Link from "next/link";
import { cloudinaryDelivery, cloudinarySrcSet } from "@/lib/cloudinary-delivery";
import { FavouriteButton } from "./favourite-button";
import { AutoFilterForm } from "./auto-filter-form";
import { CollectionLink } from "./collection-link";
import { OutlineIcon } from "./property-icons";
import { propertyAttributes } from "@/lib/property-attributes";
import { formatPropertyLocation } from "@/lib/property-location";

type Property = {
  id: string;
  slug: string;
  title: string;
  purpose: string;
  propertyType: string;
  priceNaira: string;
  status?: string;
  rentPeriod: string | null;
  city: string;
  state: string;
  neighbourhood: string;
  bedrooms?: number | null;
  bathrooms?: number | null;
  toilets?: number | null;
  parkingSpaces?: number | null;
  floorAreaSqm?: string | null;
  plotSizeSqm?: string | null;
  verified: boolean;
  featured: boolean;
  coverImage: {
    url: string;
    altText: string;
    width: number;
    height: number;
  };
};

export function ArchMark({ className = "", title = "Prime Haven Properties" }: {
  className?: string;
  title?: string;
}) {
  return <svg
    className={className}
    viewBox="0 0 44 48"
    fill="none"
    role={title ? "img" : undefined}
    aria-label={title || undefined}
    aria-hidden={title ? undefined : true}
  >
    <use href="/brand-mark.svg#prime-haven-mark" />
  </svg>;
}

export function Brand({ inverse = false }: {
  inverse?: boolean;
}) {
  return <Link className={`brand${inverse ? " brand-inverse" : ""}`} href="/" aria-label="Prime Haven Properties home">
    <ArchMark className="brand-mark" />
    <span className="brand-name">PRIME HAVEN<span>PROPERTIES</span></span>
  </Link>;
}

export function SiteHeader({ featured = false, active = "" }: {
  featured?: boolean;
  active?: "properties" | "favourites" | "about" | "contact" | "";
}) {
  const propertyLink = <Link href="/properties" aria-current={active === "properties" ? "page" : undefined}>Properties</Link>;
  return <header className="site-header"><Brand />
    <nav className="main-nav" aria-label="Main navigation">
      {propertyLink}<Link href="/favourites" aria-current={active === "favourites" ? "page" : undefined}>Favourites</Link><Link href="/about" aria-current={active === "about" ? "page" : undefined}>About us</Link><Link href="/contact" aria-current={active === "contact" ? "page" : undefined}>Contact</Link>
    </nav>
    <Link className="header-cta" href="/properties">Begin your search <svg className="header-arrow" viewBox="0 0 20 20" aria-hidden="true"><path d="M4 15 15 4M6 4h9v9" /></svg></Link>
    <details className="mobile-site-menu"><summary aria-label="Open mobile menu"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none"><path d="M4 7h16M4 12h16M4 17h16" /></svg></summary><nav aria-label="Mobile navigation">{propertyLink}<Link href="/favourites" aria-current={active === "favourites" ? "page" : undefined}>Favourites</Link>{featured && <Link href="/#featured">Featured</Link>}<Link href="/about" aria-current={active === "about" ? "page" : undefined}>About us</Link><Link href="/contact" aria-current={active === "contact" ? "page" : undefined}>Contact</Link><Link href="/properties">Begin your search ↗</Link></nav></details>
  </header>;
}

export function PropertySearch({ initial }: {
  initial: Record<string, string | string[] | undefined>;
}) {
  const query = new URLSearchParams();
  for (const key of ["purpose", "propertyType", "location", "maxPriceNaira"])
    if (typeof initial[key] === "string")
      query.set(key, initial[key]);
  return <AutoFilterForm className="property-search" action="/" submitAction="/properties" query={query.toString()}>
    <label className="search-field"><span>Looking to</span><select name="purpose" defaultValue={typeof initial.purpose === "string" ? initial.purpose : ""}>
      <option value="">Buy or rent</option><option value="FOR_SALE">Buy</option><option value="FOR_RENT">Rent</option>
    </select></label>
    <label className="search-field"><span>Property type</span><select name="propertyType" defaultValue={typeof initial.propertyType === "string" ? initial.propertyType : ""}>
      <option value="">Any type</option><option value="HOUSE">House</option><option value="APARTMENT">Apartment</option><option value="DUPLEX">Duplex</option><option value="TERRACE">Terrace</option><option value="LAND">Land</option><option value="COMMERCIAL">Commercial</option><option value="OFFICE">Office</option><option value="SHOP">Shop</option>
    </select></label>
    <label className="search-field search-location"><span>Where</span><input
      type="search"
      name="location"
      placeholder="City or neighbourhood"
      defaultValue={typeof initial.location === "string" ? initial.location : ""}
      maxLength={120}
     /></label>
    <label className="search-field search-price"><span>Maximum price</span><input
      inputMode="numeric"
      pattern="[1-9][0-9]{0,18}"
      maxLength={19}
      name="maxPriceNaira"
      placeholder="Any price"
      aria-label="Maximum price in naira"
      defaultValue={typeof initial.maxPriceNaira === "string" ? initial.maxPriceNaira : ""}
     /></label>
    <button className="search-submit" type="submit" aria-label="Search properties"><span>Find a home</span><svg className="button-arrow" viewBox="0 0 20 20" aria-hidden="true"><path d="M4 15 15 4M6 4h9v9" /></svg></button>
  </AutoFilterForm>;
}

function PropertyCard({ property, index }: {
  property: Property;
  index: number;
}) {
  const price = new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", maximumFractionDigits: 0 }).format(BigInt(property.priceNaira));
  const term = property.rentPeriod === "PER_MONTH" ? " / month" : property.rentPeriod === "PER_YEAR" ? " / year" : "";
  const location = formatPropertyLocation(property.neighbourhood, property.city, property.state);
  return <article className={`property-card${index % 3 === 1 ? " card-offset" : ""}`}>
    <div className="card-image-wrap">
      <Link className="card-image-link" href={`/properties/${property.slug}`} aria-label={`View ${property.title}`}>
        <picture><source srcSet={cloudinarySrcSet(property.coverImage.url, [480, 960, 1440])} sizes="(max-width: 640px) 100vw, (max-width: 1000px) 50vw, 33vw" /><Image
          className="card-image"
          src={cloudinaryDelivery(property.coverImage.url, 960)}
          alt={property.coverImage.altText}
          width={property.coverImage.width}
          height={property.coverImage.height}
          unoptimized
         /></picture>
        <span className="card-kind">{property.purpose === "FOR_RENT" ? "For rent" : "For sale"}</span>
      </Link>
      <FavouriteButton id={property.id} title={property.title} />
      {property.featured && <span className="card-featured info-badge info-badge--featured">Featured</span>}
      {property.status === "UNDER_OFFER" && <span className="card-offer info-badge info-badge--offer">Under offer</span>}
    </div>
    <div className="card-body">
      <div className="card-price">{price}<span>{term}</span></div>
      <h3><Link href={`/properties/${property.slug}`}>{property.title}</Link></h3>
      <p className="card-location"><span aria-hidden="true">⌖</span> {location}</p>
      <div className="card-meta"><span>{property.propertyType.toLowerCase().replaceAll("_", " ")}</span>
        {propertyAttributes(property).slice(0, 3).map(attribute => <span className="card-attribute" key={attribute.key}>
          <OutlineIcon name={attribute.key} />{attribute.value} {attribute.short}
        </span>)}
        {property.verified && <span className="verified-label"><StatusBadge label="Verified" /></span>}
      </div>
    </div>
  </article>;
}

export function PropertyGrid({ properties, variant = "recent" }: {
  properties: Property[];
  variant?: "recent" | "featured";
}) {
  return <div className={`property-grid${variant === "featured" ? " featured-grid" : ""}`}>
    {properties.map((property, index) => <PropertyCard key={property.id} property={property} index={index} />)}
  </div>;
}

export function StatePanel({ kind }: {
  kind: "unavailable" | "empty-search" | "empty";
}) {
  const copy = kind === "unavailable" ? ["Collection unavailable", "Listings could not be loaded right now. Check your connection and try again."] : kind === "empty-search" ? ["No homes match your search.", "Try another location, price or property type to widen your search."] : ["Our collection is growing.", "New properties will appear here as they become available."];
  return <div className="state-panel" role={kind === "unavailable" ? "alert" : "status"}><ArchMark className="state-mark" title="" /><p className="eyebrow">The Prime Haven collection</p><h3>{copy[0]}</h3><p>{copy[1]}</p>{kind === "empty-search" && <Link className="text-link" href="/">Clear search <span aria-hidden="true">↗</span></Link>}{kind === "unavailable" && <Link className="text-link" href="/">Try again <span aria-hidden="true">↗</span></Link>}</div>;
}

export function SignatureLoader({ label = "Loading properties" }: {
  label?: string;
}) {
  return <span className="signature-loader" role="status" aria-label={label}>
    <svg viewBox="0 0 44 48" fill="none" aria-hidden="true">
      <use className="loader-arch loader-arch-outer" href="/brand-mark.svg#mark-outer" />
      <use className="loader-arch loader-arch-middle" href="/brand-mark.svg#mark-middle" />
      <use className="loader-arch loader-arch-inner" href="/brand-mark.svg#mark-inner" />
    </svg>
  </span>;
}

export function LoadingState() { return <div className="loading-state"><SignatureLoader /></div>; }

export function PropertyGridSkeleton() {
  return <div className="property-grid property-grid-skeleton" aria-hidden="true">
    {Array.from({ length: 6 }, (_, index) => <div className="property-skeleton" key={index}><div className="skeleton-image" /><div className="skeleton-line skeleton-price" /><div className="skeleton-line skeleton-title" /><div className="skeleton-line skeleton-meta" /></div>)}
  </div>;
}

export function StatusBadge({ label, tone = "verified" }: {
  label: string;
  tone?: "verified" | "neutral";
}) { return <span className={`status-badge status-${tone}${tone === "verified" ? " info-badge info-badge--verified" : ""}`}>{label}</span>; }

export function SiteFooter() {
  return <footer className="site-footer" id="contact">
    <div className="footer-top"><div><Brand inverse /><p className="footer-tagline">A Higher Standard of Living.</p></div><div className="footer-note"><p>Thoughtfully found.<br />Considered at every turn.</p><CollectionLink>Explore the collection <svg className="inline-arrow" viewBox="0 0 20 20" aria-hidden="true"><path d="M4 15 15 4M6 4h9v9" /></svg></CollectionLink></div><ArchMark className="footer-watermark" title="" /></div>
    <nav className="footer-navigation" aria-label="Footer navigation"><div><Link href="/properties">Properties</Link><Link href="/favourites">Favourites</Link><Link href="/about">About us</Link><Link href="/contact">Contact</Link></div><div><Link href="/privacy">Privacy policy</Link><Link href="/terms">Terms of use</Link><Link className="footer-staff-link" href="/staff/sign-in">Staff sign-in</Link></div></nav>
    <div className="footer-bottom"><span>© {new Date().getFullYear()} Prime Haven Properties</span><span className="fiction-notice">Concept project: listings are fictional</span><span>LAGOS · NIGERIA</span></div>
  </footer>;
}

export function ButtonLink({ href, children }: {
  href: string;
  children: React.ReactNode;
}) { return <Link className="text-link" href={href}>{children}<svg className="inline-arrow" viewBox="0 0 20 20" aria-hidden="true"><path d="M4 15 15 4M6 4h9v9" /></svg></Link>; }
