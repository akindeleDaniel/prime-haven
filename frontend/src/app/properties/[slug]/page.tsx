import type { Metadata } from "next";
import Link from "next/link";
import Image from "next/image";
import { cloudinaryDelivery } from "@/lib/cloudinary-delivery";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { cache } from "react";
import { PropertyGrid, SiteFooter, SiteHeader } from "@/components/site";
import { PropertyViewCounter, PublicActions, PublicGallery } from "@/components/public-property-interactions";
import { PropertyInquiryDialog } from "@/components/public-inquiry";
import { amenityIconKey, OutlineIcon } from "@/components/property-icons";
import { propertyAttributes } from "@/lib/property-attributes";
import { formatPropertyLocation } from "@/lib/property-location";
import { fetchDiscovery } from "@/lib/server/discovery";
import { isPublicListing, listingDescription, listingPrice, socialCoverUrl, whatsappHref, type PublicDetail, type PublicListing } from "@/lib/public-detail";
import "./property-detail.css";
import "@/components/public-inquiry.css";

type Props = {
  params: Promise<{
    slug: string;
  }>;
};

type DetailState = {
  kind: "listing";
  data: PublicListing;
} | {
  kind: "unavailable";
} | {
  kind: "missing";
} | {
  kind: "error";
};

type Similar = Parameters<typeof PropertyGrid>[0]["properties"];

const getDetail = cache(async (slug: string): Promise<DetailState> => {
  try {
    const response = await fetchDiscovery("detail", new URLSearchParams(), slug);
    if (response.status === 404)
      return { kind: "missing" };
    if (!response.ok)
      return { kind: "error" };
    const { data } = await response.json() as {
      data: PublicDetail;
    };
    return isPublicListing(data) ? { kind: "listing", data } : { kind: "unavailable" };
  } catch {
    return { kind: "error" };
  }
});

async function getSimilar(slug: string): Promise<Similar> {
  try {
    const response = await fetchDiscovery("similar", new URLSearchParams(), slug);
    return response.ok ? (await response.json() as {
      data: Similar;
    }).data : [];
  } catch {
    return [];
  }
}

async function getWhatsAppNumber(): Promise<string | null> {
  try {
    const response = await fetchDiscovery("settings");
    return response.ok ? (await response.json() as {
      data: {
        whatsappNumber: string | null;
      };
    }).data.whatsappNumber : null;
  } catch {
    return null;
  }
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  await connection();
  const { slug } = await params;
  const state = await getDetail(slug);
  const path = `/properties/${encodeURIComponent(slug)}`;
  if (state.kind !== "listing")
    return {
      title: state.kind === "unavailable" ? "Property unavailable" : "Property not found",
      description: "This property is unavailable. Explore current Prime Haven listings. Concept project: listings are fictional.",
      robots: { index: false, follow: false }, alternates: { canonical: path },
    };
  const property = state.data;
  const description = listingDescription(property);
  const socialImage = socialCoverUrl(property.coverImage.url);
  return {
    title: property.title, description, alternates: { canonical: path },
    openGraph: {
      type: "website", url: path, title: `${property.title} | Prime Haven Properties`, description,
      images: [{ url: socialImage, width: 1200, height: 630, alt: property.coverImage.altText || property.title }]
    },
    twitter: { card: "summary_large_image", title: `${property.title} | Prime Haven Properties`, description, images: [socialImage] },
  };
}

function Facts({ property }: {
  property: PublicListing;
}) {
  const facts = [
    ["Property type", property.propertyType.toLowerCase().replaceAll("_", " ")],
    ["Purpose", property.purpose === "FOR_RENT" ? "For rent" : "For sale"],
    ["Furnishing", property.furnishing?.toLowerCase().replaceAll("_", " ")],
    ["Title document", property.propertyType === "LAND" ? property.titleDocumentType : null],
  ].filter(([, value]) => value !== null && value !== undefined);
  return <dl className="detail-facts">
    {facts.map(([label, value]) => <div key={label}>
      <dt>
        {label}
      </dt>
      <dd>
        {value}
      </dd>
    </div>)}
    {propertyAttributes(property).map(attribute => <div key={attribute.key}>
      <dt><OutlineIcon name={attribute.key} />{attribute.label}</dt>
      <dd>{attribute.value}</dd>
    </div>)}
  </dl>;
}

function StatePage({ unavailable }: {
  unavailable: boolean;
}) {
  return <>
    <SiteHeader active="properties" />
    <main className="property-detail-page detail-state" id="main-content">
    <p className="eyebrow">The Prime Haven collection</p>
      <h1>
        {unavailable ? "This property is unavailable." : "Property details unavailable."}
      </h1>
    <p>
        {unavailable ? "This listing is no longer available to view. Explore our current collection." : "We could not load this property right now. Please try again."}
      </p>
    <Link className="detail-primary-link" href="/properties">Browse properties ↗</Link>
    <p className="detail-concept">Concept project: listings are fictional</p>
  </main>
    <SiteFooter />
  </>;
}

export default async function PropertyDetailPage({ params }: Props) {
  await connection();
  const { slug } = await params;
  const state = await getDetail(slug);
  if (state.kind === "missing")
    notFound();
  if (state.kind !== "listing")
    return <StatePage unavailable={state.kind === "unavailable"} />;
  const property = state.data;
  const [similar, agencyWhatsApp] = await Promise.all([getSimilar(slug), getWhatsAppNumber()]);
  const path = `/properties/${property.slug}`;
  const publicUrl = new URL(path, process.env.SITE_URL ?? "http://localhost:3000").toString();
  const whatsapp = whatsappHref(property.agent.phone, property.title, publicUrl)
    ?? whatsappHref(agencyWhatsApp, property.title, publicUrl);
  const location = formatPropertyLocation(property.neighbourhood, property.city, property.state);
  const publishedDate = new Date(property.publishedAt).toLocaleDateString("en-NG", { day: "numeric", month: "long", year: "numeric", timeZone: "Africa/Lagos" });
  const structured = {
    "@context": "https://schema.org", "@type": "RealEstateListing", name: property.title,
    description: property.description, url: publicUrl, image: property.images.map(image => image.url), datePosted: property.publishedAt,
    address: {
      "@type": "PostalAddress", addressLocality: property.city, addressRegion: property.state,
      ...(property.exactAddress ? { streetAddress: property.exactAddress } : {})
    },
    offers: { "@type": "Offer", price: property.priceNaira, priceCurrency: "NGN", availability: property.status === "UNDER_OFFER" ? "https://schema.org/LimitedAvailability" : "https://schema.org/InStock" }
  };
  return <>
    <SiteHeader active="properties" />
    <main className="property-detail-page" id="main-content">
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(structured).replace(/</g, "\\u003c") }} />
    <nav className="detail-breadcrumb" aria-label="Breadcrumb">
        <Link href="/">Home</Link>
        <span className="breadcrumb-chevron" aria-hidden="true">›</span>
        <Link href="/properties">Properties</Link>
        <span className="breadcrumb-chevron" aria-hidden="true">›</span>
        <span aria-current="page">
          {property.title}
        </span>
      </nav>
    <header className="detail-heading">
        <div>
          <p className="eyebrow">
            {property.reference} · {property.purpose === "FOR_RENT" ? "For rent" : "For sale"}
          </p>
          <h1>
            {property.title}
          </h1>
          <p className="detail-location">⌖ {location}
          </p>
          <div className="detail-badges">
            {property.status === "UNDER_OFFER" && <span className="info-badge info-badge--offer">Under offer</span>}
            {property.verified && <span className="info-badge info-badge--verified">Verified</span>}
            {property.featured && <span className="info-badge info-badge--featured">Featured</span>}
            {property.negotiable && <span className="info-badge info-badge--negotiable">Negotiable</span>}
          </div>
        </div>
        <PublicActions id={property.id} slug={property.slug} title={property.title} />
      </header>
    <div className="detail-topline">
        <div>
          <p className="eyebrow">Asking price</p>
          <strong>
            {listingPrice(property)}
          </strong>
          {property.negotiable && <span className="info-badge info-badge--negotiable">Negotiable</span>}
        </div>
        <ul aria-label="Key property facts">
          {propertyAttributes(property).slice(0, 4).map(attribute => <li key={attribute.key}>
            <OutlineIcon name={attribute.key} />{attribute.value} {attribute.short}
          </li>)}
        </ul>
      </div>
    <PublicGallery images={property.images} title={property.title} />
    <div className="detail-columns">
        <div className="detail-content">
      <section>
            <p className="eyebrow">The details</p>
            <h2>At a glance</h2>
            <Facts property={property} />
          </section>
      <section>
            <p className="eyebrow">A closer look</p>
            <h2>About this property</h2>
            <p className="detail-description">
              {property.description}
            </p>
          </section>
      <section>
            <p className="eyebrow">What comes with it</p>
            <h2>Amenities</h2>
            {property.amenities.length ? <ul className="detail-amenities">
              {property.amenities.map(amenity => <li key={amenity.id}>
                <OutlineIcon name={amenityIconKey(amenity.iconKey)} />{amenity.name}
              </li>)}
            </ul> : <p>No amenities listed.</p>}
          </section>
      <section>
            <p className="eyebrow">The neighbourhood</p>
            <h2>Location</h2>
            <p>
              {location}
            </p>
            {property.exactAddress && <p className="detail-address">
              {property.exactAddress}
            </p>}
          </section>
    </div>
        <aside className="detail-aside">
          <div className="detail-agent-card">
            <p className="eyebrow">Your local contact</p>
            <div className="detail-agent-identity">
              {property.agent.photoUrl ? <Image src={cloudinaryDelivery(property.agent.photoUrl, 144)} alt={property.agent.name} width={72} height={72} unoptimized /> : <span className="detail-agent-avatar" aria-hidden="true">
                {property.agent.name.slice(0, 1)}
              </span>}
              <div>
                <h2>
                  {property.agent.name}
                </h2>
                <span>Prime Haven agent</span>
              </div>
            </div>
      {property.agent.biography && <p>
              {property.agent.biography}
            </p>}
      <PropertyInquiryDialog propertyId={property.id} title={property.title} />
      {whatsapp ? <a className="detail-whatsapp" href={whatsapp} target="_blank" rel="noopener noreferrer">WhatsApp instead ↗</a>
        : <p className="detail-agent-note">WhatsApp is unavailable for this example contact. Use the inquiry form to reach the agent.</p>}
      <p className="detail-agent-note">Property reference: {property.reference}
            </p>
          </div>
        <div className="detail-record">
            <span>Published {publishedDate}
            </span>
            <PropertyViewCounter slug={property.slug} initial={property.viewCount} />
          </div>
      </aside>
      </div>
    {similar.length > 0 && <section className="detail-similar">
        <div className="detail-similar-heading">
          <div>
            <p className="eyebrow">Keep exploring</p>
            <h2>Similar <em>properties</em>
            </h2>
          </div>
          <Link href="/properties">View all properties ↗</Link>
        </div>
        <PropertyGrid properties={similar} />
      </section>}
    <p className="detail-concept">Concept project: listings are fictional</p>
  </main>
    <SiteFooter />
  </>;
}
