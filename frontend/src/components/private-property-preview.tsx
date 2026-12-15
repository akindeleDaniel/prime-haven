"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { agentRequest, agentError } from "@/lib/agent-client";
import { propertyPrice, propertyTypes, statuses, type PropertyContent, type PropertyStatus } from "@/lib/agent-properties";
import { ArchLoader } from "./arch-loader";
import { amenityIconKey, OutlineIcon } from "./property-icons";
import { propertyAttributes } from "@/lib/property-attributes";

type Preview = {
  status: PropertyStatus;
  reference: string;
  isPreview: true;
  content: PropertyContent;
  gallery: {
    id: string;
    url: string;
    width: number;
    height: number;
    position: number;
    isCover: boolean;
    caption: string;
    altText: string;
  }[];
  amenities: {
    id: string;
    name: string;
    iconKey: string | null;
  }[];
  agent: {
    name: string;
    phone: string;
    biography: string | null;
  };
  conceptNotice: string;
};

export function PrivatePropertyPreview({ id }: {
  id: string;
}) {
  const [data, setData] = useState<Preview | null>(null);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    agentRequest<{
      data: Preview;
    }>(`/api/v1/properties/${id}/preview`, undefined, controller.signal).then(({ payload }) => {
      if (!controller.signal.aborted)
        setData(payload.data);
    }).catch(caught => {
      if (!controller.signal.aborted)
        setError(agentError(caught));
    });
    return () => controller.abort();
  }, [id, revision]);
  if (error)
    return <section className="admin-card admin-state" role="alert">
      <h1>Private preview unavailable</h1>
      <p>
        {error}
      </p>
      <button className="admin-button secondary" type="button" onClick={() => { setError(""); setRevision(value => value + 1); }}>Retry</button>
      <p>
        <Link className="admin-text-link" href="/agent/properties">My properties</Link>
      </p>
    </section>;
  if (!data)
    return <section className="admin-card admin-state" role="status">
      <ArchLoader label="Loading private property preview" />
      <p>Loading private preview…</p>
    </section>;
  const content = data.content;
  const attributes = propertyAttributes(content);
  const gallery = [...data.gallery].sort((left, right) => Number(right.isCover) - Number(left.isCover) || left.position - right.position);
  const facts = [
    ["Property type", content.propertyType ? propertyTypes[content.propertyType] : null], ["Purpose", content.purpose === "FOR_SALE" ? "For sale" : content.purpose === "FOR_RENT" ? "For rent" : null],
    ["Rental period", content.rentPeriod?.toLowerCase().replaceAll("_", " ") ?? null],
    ["Furnishing", content.furnishing?.toLowerCase().replaceAll("_", " ")],
    ["Title-document type", content.propertyType === "LAND" ? content.titleDocumentType : null],
    ...attributes.map(attribute => [attribute.label, attribute.value]),
  ].filter(([, value]) => value !== null && value !== undefined);
  return <div className="private-property-preview">
    <div className="private-preview-notice">
      <div>
        <strong>Private preview</strong>
        <p>This preview is visible only to authorized staff. Public availability follows the listing status.</p>
      </div>
      <span className="admin-badge">
        {statuses[data.status]}
      </span>
      <Link className="admin-button secondary" href={["DRAFT", "PUBLISHED", "UNDER_OFFER"].includes(data.status) ? `/agent/properties/${id}` : "/agent/properties"}>
        {["DRAFT", "PUBLISHED", "UNDER_OFFER"].includes(data.status) ? "Back to editor" : "My properties"}
      </Link>
    </div>
    <header className="private-preview-heading">
      <p className="admin-eyebrow">
        {data.reference} · {content.propertyType ? propertyTypes[content.propertyType] : "PROPERTY DRAFT"}
      </p>
      <h1>
        {content.title || "Your property title will appear here"}
      </h1>
      <p>
        {[content.neighbourhood, content.city, content.state].filter(Boolean).join(", ") || "Location not yet provided"}
      </p>
      <strong className="private-preview-price">
        {propertyPrice(content)}
      </strong>
      {content.negotiable && <span className="admin-badge info-badge--negotiable">Negotiable</span>}
    </header>
    {gallery.length ? <div className="private-preview-gallery">
      {gallery.map(image => <figure key={image.id} className={image.isCover ? "is-cover" : ""}>
      {/* Authorized delivery URLs bypass the public optimizer and its cache. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={image.url}
        alt={image.altText || image.caption}
        width={image.width}
        height={image.height}
        loading={image.isCover ? "eager" : "lazy"}
        referrerPolicy="no-referrer"
       />
        <figcaption>
          {image.caption}
        </figcaption>
      </figure>)}
    </div> : <div className="private-preview-no-images">
      <p>No images have been attached to this draft.</p>
    </div>}
    <div className="private-preview-columns">
      <div>
        <section className="private-preview-section">
          <p className="admin-eyebrow">A CLOSER LOOK</p>
          <h2>About this property</h2>
          <p className="private-preview-description">
            {content.description || "A property description has not been added yet."}
          </p>
        </section>
        <section className="private-preview-section">
          <h2>Property details</h2>
          {facts.length ? <dl className="private-preview-facts">
            {facts.map(([label, value]) => <div key={label}>
              <dt>
                {attributes.find(attribute => attribute.label === label)?.key && <OutlineIcon name={attributes.find(attribute => attribute.label === label)!.key} />}{label}
              </dt>
              <dd>
                {value}
              </dd>
            </div>)}
          </dl> : <p>Property details have not been added yet.</p>}
        </section>
        <section className="private-preview-section">
          <h2>Amenities</h2>
          {data.amenities.length ? <ul className="private-preview-amenities">
            {data.amenities.map(amenity => <li key={amenity.id}>
              <OutlineIcon name={amenityIconKey(amenity.iconKey)} />{amenity.name}
            </li>)}
          </ul> : <p>No amenities selected.</p>}
        </section>
        <section className="private-preview-section">
          <h2>Location</h2>
          <p>
            {[content.neighbourhood, content.city, content.state].filter(Boolean).join(", ") || "Location not yet provided"}
          </p>
          <p>
            {content.showExactAddress ? content.exactAddress || "Exact address not yet provided" : "Exact address hidden from the public listing."}
          </p>
          <small>Address visibility follows the listing’s public privacy setting.</small>
        </section>
      </div>
      <aside className="admin-card private-preview-agent">
        <p className="admin-eyebrow">YOUR AGENT</p>
        <h2>
          {data.agent.name}
        </h2>
        <p>
          {data.agent.phone}
        </p>
        {data.agent.biography && <p>
          {data.agent.biography}
        </p>}
        <p className="admin-fine-print">Inquiry and contact actions are unavailable in this private preview.</p>
      </aside>
    </div>
    <p className="private-preview-concept">Concept project: listings are fictional</p>
  </div>;
}
