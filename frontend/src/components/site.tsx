import Image from "next/image";
import Link from "next/link";
import { FavouriteButton } from "./favourite-button";

type Property = {
  id: string; slug: string; title: string; purpose: string; propertyType: string; priceNaira: string;
  rentPeriod: string | null; city: string; state: string; neighbourhood: string; bedrooms?: number | null;
  bathrooms?: number | null; verified: boolean; featured: boolean;
  coverImage: { url: string; altText: string; width: number; height: number };
};

export function ArchMark({ className = "", title = "Prime Haven Properties" }: { className?: string; title?: string }) {
  return <svg className={className} viewBox="0 0 44 48" fill="none" role={title ? "img" : undefined} aria-label={title || undefined} aria-hidden={title ? undefined : true}>
    <use href="/brand-mark.svg#prime-haven-mark" />
  </svg>;
}

export function Brand({ inverse = false }: { inverse?: boolean }) {
  return <Link className={`brand${inverse ? " brand-inverse" : ""}`} href="/" aria-label="Prime Haven Properties home">
    <ArchMark className="brand-mark" />
    <span className="brand-name">PRIME HAVEN<span>PROPERTIES</span></span>
  </Link>;
}

export function SiteHeader({ featured = false }: { featured?: boolean }) {
  return <header className="site-header"><Brand />
    <nav className="main-nav" aria-label="Main navigation">
      <a href="#discover">Find a home</a>{featured && <a href="#featured">Featured</a>}<a href="#agency">Our approach</a>
    </nav>
    <a className="header-cta" href="#discover">Begin your search <svg className="header-arrow" viewBox="0 0 20 20" aria-hidden="true"><path d="M4 15 15 4M6 4h9v9" /></svg></a>
  </header>;
}

export function PropertySearch({ initial }: { initial: Record<string, string | string[] | undefined> }) {
  return <form className="property-search" action="/" method="get">
    <label className="search-field"><span>Looking to</span><select name="purpose" defaultValue={typeof initial.purpose === "string" ? initial.purpose : ""}>
      <option value="">Buy or rent</option><option value="FOR_SALE">Buy</option><option value="FOR_RENT">Rent</option>
    </select></label>
    <label className="search-field"><span>Property type</span><select name="propertyType" defaultValue={typeof initial.propertyType === "string" ? initial.propertyType : ""}>
      <option value="">Any type</option><option value="HOUSE">House</option><option value="APARTMENT">Apartment</option><option value="DUPLEX">Duplex</option><option value="TERRACE">Terrace</option><option value="LAND">Land</option><option value="COMMERCIAL">Commercial</option><option value="OFFICE">Office</option><option value="SHOP">Shop</option>
    </select></label>
    <label className="search-field search-location"><span>Where</span><input type="search" name="location" placeholder="City or neighbourhood" defaultValue={typeof initial.location === "string" ? initial.location : ""} maxLength={120} /></label>
    <label className="search-field search-price"><span>Maximum price</span><input inputMode="numeric" pattern="[1-9][0-9]{0,18}" maxLength={19} name="maxPriceNaira" placeholder="Any price" aria-label="Maximum price in naira" defaultValue={typeof initial.maxPriceNaira === "string" ? initial.maxPriceNaira : ""} /></label>
    <button className="search-submit" type="submit" aria-label="Search properties"><span>Find a home</span><svg className="button-arrow" viewBox="0 0 20 20" aria-hidden="true"><path d="M4 15 15 4M6 4h9v9" /></svg></button>
  </form>;
}

function PropertyCard({ property, index }: { property: Property; index: number }) {
  const price = new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", maximumFractionDigits: 0 }).format(BigInt(property.priceNaira));
  const term = property.rentPeriod === "PER_MONTH" ? " / month" : property.rentPeriod === "PER_YEAR" ? " / year" : "";
  return <article className={`property-card${index % 3 === 1 ? " card-offset" : ""}`}>
    <div className="card-image-wrap">
      <Image className="card-image" src={property.coverImage.url} alt={property.coverImage.altText} width={property.coverImage.width} height={property.coverImage.height} unoptimized sizes="(max-width: 640px) 100vw, (max-width: 1000px) 50vw, 33vw" />
      <span className="card-kind">{property.purpose === "FOR_RENT" ? "For rent" : "For sale"}</span>
      <FavouriteButton id={property.id} title={property.title} />
      {property.featured && <span className="card-featured">Featured</span>}
    </div>
    <div className="card-body">
      <div className="card-price">{price}<span>{term}</span></div>
      <h3>{property.title}</h3>
      <p className="card-location"><span aria-hidden="true">⌖</span> {property.neighbourhood}, {property.city}</p>
      <div className="card-meta"><span>{property.propertyType.toLowerCase().replaceAll("_", " ")}</span>
        {property.bedrooms != null && <span>{property.bedrooms} bed</span>}{property.bathrooms != null && <span>{property.bathrooms} bath</span>}
        {property.verified && <span className="verified-label"><StatusBadge label="Verified" /></span>}
      </div>
    </div>
  </article>;
}

export function PropertyGrid({ properties, variant = "recent" }: { properties: Property[]; variant?: "recent" | "featured" }) {
  return <div className={`property-grid${variant === "featured" ? " featured-grid" : ""}`}>
    {properties.map((property, index) => <PropertyCard key={property.id} property={property} index={index} />)}
  </div>;
}

export function StatePanel({ kind }: { kind: "unavailable" | "empty-search" | "empty" }) {
  const copy = kind === "unavailable" ? ["Collection unavailable", "Listings could not be loaded right now. Check your connection and try again."] : kind === "empty-search" ? ["No homes match your search.", "Try another location, price or property type to widen your search."] : ["Our collection is growing.", "New properties will appear here as they become available."];
  return <div className="state-panel" role={kind === "unavailable" ? "alert" : "status"}><ArchMark className="state-mark" title="" /><p className="eyebrow">The Prime Haven collection</p><h3>{copy[0]}</h3><p>{copy[1]}</p>{kind === "empty-search" && <Link className="text-link" href="/">Clear search <span aria-hidden="true">↗</span></Link>}{kind === "unavailable" && <Link className="text-link" href="/">Try again <span aria-hidden="true">↗</span></Link>}</div>;
}
export function LoadingState() { return <div className="loading-state" role="status" aria-label="Loading properties"><ArchMark className="loading-mark" title="" /></div>; }

export function StatusBadge({ label, tone = "verified" }: { label: string; tone?: "verified" | "neutral" }) { return <span className={`status-badge status-${tone}`}>{label}</span>; }

export function SiteFooter() {
  return <footer className="site-footer" id="contact">
    <div className="footer-top"><div><Brand inverse /><p className="footer-tagline">A Higher Standard of Living.</p></div><div className="footer-note"><p>Thoughtfully found.<br />Considered at every turn.</p><a href="#discover">Explore the collection <svg className="inline-arrow" viewBox="0 0 20 20" aria-hidden="true"><path d="M4 15 15 4M6 4h9v9" /></svg></a></div><ArchMark className="footer-watermark" title="" /></div>
    <div className="footer-bottom"><span>© {new Date().getFullYear()} Prime Haven Properties</span><span className="fiction-notice">Concept project: listings are fictional</span><span>LAGOS · NIGERIA</span></div>
  </footer>;
}

export function ButtonLink({ href, children }: { href: string; children: React.ReactNode }) { return <Link className="text-link" href={href}>{children}<svg className="inline-arrow" viewBox="0 0 20 20" aria-hidden="true"><path d="M4 15 15 4M6 4h9v9" /></svg></Link>; }
