"use client";
/* eslint-disable @next/next/no-img-element -- Authorized staff delivery URLs bypass the public optimizer cache. */
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { adminRequest, AdminRequestError, requestMessage, type AgentAccount } from "@/lib/admin-client";
import { adminStatuses, propertyDate, type AdminProperty } from "@/lib/admin-properties";
import { propertyPrice, propertyTypes } from "@/lib/agent-properties";
import { ArchLoader } from "./arch-loader";
import { ToastNotice, useConfirmation } from "./portal-feedback";

export function AdminPropertyReview({ id }: { id: string }) {
  const confirmation = useConfirmation();
  const [property, setProperty] = useState<AdminProperty | null>(null);
  const [etag, setEtag] = useState<string | null>(null);
  const [agent, setAgent] = useState<AgentAccount | null>(null);
  const [error, setError] = useState("");
  const [actionError, setActionError] = useState("");
  const [notice, setNotice] = useState("");
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState("");
  const [pending, setPending] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [revision, setRevision] = useState(0);
  const inFlight = useRef(false);
  useEffect(() => {
    const controller = new AbortController();
    adminRequest<{ data: AdminProperty }>(`/api/v1/admin/properties/${id}`, undefined, controller.signal).then(async ({ payload, etag: headerEtag }) => {
      if (controller.signal.aborted) return;
      setProperty(payload.data); setEtag(headerEtag ?? payload.data.etag);
      try {
        const { payload: owner } = await adminRequest<{ data: AgentAccount }>(`/api/v1/admin/agents/${payload.data.ownerId}`, undefined, controller.signal);
        if (!controller.signal.aborted) setAgent(owner.data);
      } catch { if (!controller.signal.aborted) setAgent(null); }
    }).catch(caught => { if (!controller.signal.aborted) setError(requestMessage(caught)); });
    return () => controller.abort();
  }, [id, revision]);
  function reload() { setProperty(null); setAgent(null); setEtag(null); setError(""); setActionError(""); setBlocked(false); setNotice(""); setRevision(value => value + 1); }
  async function moderate(status: "PUBLISHED" | "DRAFT", event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    if (inFlight.current || !property || property.status !== "PENDING_REVIEW" || !etag || blocked) return;
    const trimmed = reason.trim();
    if (status === "DRAFT" && trimmed.length < 10) { setReasonError("Give the agent at least 10 characters of specific feedback."); return; }
    if (!await confirmation.ask(status === "PUBLISHED" ? "Approve property?" : "Reject property?", status === "PUBLISHED" ? `Approve ${property.reference} for public publication?` : `Return ${property.reference} to the agent as a draft with your feedback?`, status === "PUBLISHED" ? "Approve and publish" : "Reject and return")) return;
    inFlight.current = true; setPending(true); setActionError(""); setReasonError(""); setNotice("");
    try {
      const { payload, etag: nextEtag } = await adminRequest<{ data: AdminProperty }>(`/api/v1/admin/properties/${id}/status`, {
        method: "PATCH", body: status === "DRAFT" ? { status, reason: trimmed } : { status }, etag,
      });
      setProperty(payload.data); setEtag(nextEtag ?? payload.data.etag); setReason("");
      setNotice(status === "PUBLISHED" ? "Property approved and published." : "Property returned to the agent as a draft with your feedback.");
    } catch (caught) {
      setActionError(caught instanceof AdminRequestError && [409, 412, 428].includes(caught.status)
        ? "This property changed or is no longer awaiting review. Load the latest version before deciding again."
        : requestMessage(caught));
      if (caught instanceof AdminRequestError && [409, 412, 428].includes(caught.status)) setBlocked(true);
      if (caught instanceof AdminRequestError) setReasonError(caught.fields.find(field => field.path === "reason")?.message ?? "");
    } finally { inFlight.current = false; setPending(false); }
  }
  if (error) return <section className="admin-card admin-state" role="alert"><h1>Property unavailable</h1><p>{error}</p><button className="admin-button secondary" type="button" onClick={reload}>Retry</button></section>;
  if (!property) return <section className="admin-card admin-state" role="status"><ArchLoader label="Loading property review" /><p>Loading property…</p></section>;
  const content = property.content;
  const facts: [string, string | number | null][] = [
    ["Property type", content.propertyType ? propertyTypes[content.propertyType] : null],
    ["Purpose", content.purpose === "FOR_SALE" ? "For sale" : content.purpose === "FOR_RENT" ? "For rent" : null],
    ["Rental period", content.rentPeriod?.toLowerCase().replaceAll("_", " ") ?? null],
    ["Bedrooms", content.bedrooms], ["Bathrooms", content.bathrooms], ["Toilets", content.toilets],
    ["Furnishing", content.furnishing?.toLowerCase().replaceAll("_", " ") ?? null], ["Parking spaces", content.parkingSpaces],
    ["Floor area", content.floorAreaSqm ? `${content.floorAreaSqm} m²` : null],
    ["Plot size", content.plotSizeSqm ? `${content.plotSizeSqm} m²` : null], ["Title-document type", content.titleDocumentType],
  ];
  const gallery = [...property.gallery].sort((a, b) => Number(b.isCover) - Number(a.isCover) || a.position - b.position);
  return <div className="admin-property-review">{confirmation.element}<ToastNotice message={notice} onDismiss={() => setNotice("")} />
    <Link className="admin-back-link" href={property.status === "PENDING_REVIEW" ? "/admin/review-queue" : "/admin/properties"}>← Back to {property.status === "PENDING_REVIEW" ? "review queue" : "properties"}</Link>
    <div className="admin-page-heading"><div><p className="admin-eyebrow">{property.reference} · PROPERTY REVIEW</p><h1>{content.title || "Untitled property"}</h1><p>{[content.neighbourhood, content.city, content.state].filter(Boolean).join(", ") || "Location not set"}</p></div><span className={`admin-badge${property.status === "PUBLISHED" ? " positive" : ""}`}>{adminStatuses[property.status]}</span></div>
    {notice && <p className="admin-alert"><Link href="/admin/review-queue">Return to review queue</Link></p>}
    {actionError && <div className="admin-alert error" role="alert"><p>{actionError}</p>{blocked && <button className="admin-button secondary" type="button" onClick={reload}>Load latest version</button>}</div>}
    <div className="admin-property-review-layout"><div>
      <section className="admin-card"><p className="admin-eyebrow">LISTING</p><h2>Property details</h2><p className="admin-property-price">{propertyPrice(content)}{content.negotiable && <span className="admin-badge">Negotiable</span>}</p><p className="admin-property-description">{content.description || "No description supplied."}</p><dl className="admin-property-facts">{facts.filter(([, value]) => value !== null).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl></section>
      <section className="admin-card"><p className="admin-eyebrow">IMAGES</p><h2>Gallery</h2>{gallery.length ? <div className="admin-property-gallery">{gallery.map(image => <figure key={image.id}><img src={image.url} alt={image.altText || image.caption} width={image.width} height={image.height} loading={image.isCover ? "eager" : "lazy"} referrerPolicy="no-referrer" /><figcaption>{image.isCover && <span className="admin-badge">Cover image</span>}{image.caption}</figcaption></figure>)}</div> : <p>No images attached.</p>}</section>
      <section className="admin-card"><p className="admin-eyebrow">FEATURES</p><h2>Amenities</h2>{property.amenities.length ? <ul className="admin-property-amenities">{property.amenities.map(item => <li key={item.id}>{item.name}</li>)}</ul> : <p>No amenities selected.</p>}</section>
    </div><aside>
      <section className="admin-card"><p className="admin-eyebrow">ASSIGNMENT</p><h2>Assigned agent</h2>{agent ? <><p><Link className="admin-text-link" href={`/admin/agents/${agent.id}`}>{agent.name}</Link></p><p className="admin-fine-print">{agent.accountStatus === "ACTIVE" ? "Active account" : "Deactivated account"}</p></> : <p>Agent details unavailable. ID: {property.ownerId}</p>}<dl className="admin-definition-list"><dt>Submitted</dt><dd>{propertyDate(property.submittedAt)}</dd><dt>First published</dt><dd>{propertyDate(property.publishedAt)}</dd>{property.archivedAt && <><dt>Archived</dt><dd>{propertyDate(property.archivedAt)}</dd></>}<dt>Updated</dt><dd>{propertyDate(property.updatedAt)}</dd><dt>Created</dt><dd>{propertyDate(property.createdAt)}</dd></dl></section>
      <section className="admin-card"><p className="admin-eyebrow">LOCATION</p><h2>Address & visibility</h2><p>{content.exactAddress || "No exact address supplied."}</p><p className="admin-fine-print">{content.showExactAddress ? "Exact address is marked for public display." : "Exact address is hidden from visitors."}</p></section>
      {property.status === "PENDING_REVIEW" && <section className="admin-card" aria-labelledby="moderation-heading"><p className="admin-eyebrow">DECISION</p><h2 id="moderation-heading">Moderate submission</h2><p>Approval makes this complete, reviewed record public. Rejection returns it to the agent as a Draft with your feedback.</p>{property.missingRequirements.length > 0 && <div className="admin-alert error" role="alert">The record reports missing requirements. Approval will be checked again by the backend.</div>}<div className="admin-actions"><button className="admin-button" type="button" disabled={pending || blocked || !etag} onClick={() => void moderate("PUBLISHED")}>{pending ? "Working…" : "Approve & publish"}</button></div><form className="admin-confirm-form" onSubmit={event => void moderate("DRAFT", event)}><div className="admin-field"><label htmlFor="review-reason">Reason for rejection</label><textarea id="review-reason" value={reason} onChange={event => { setReason(event.target.value); setReasonError(""); }} minLength={10} maxLength={1000} required disabled={pending || blocked} aria-invalid={!!reasonError} aria-describedby={reasonError ? "review-reason-error" : undefined} placeholder="Explain what the agent should correct before resubmitting." />{reasonError && <small className="admin-field-error" id="review-reason-error">{reasonError}</small>}</div><div className="admin-actions"><button className="admin-button secondary" type="submit" disabled={pending || blocked || !etag}>Reject & return to Draft</button></div></form></section>}
      {property.rejectionReason && <section className="admin-card"><p className="admin-eyebrow">FEEDBACK</p><h2>Latest return reason</h2><p>{property.rejectionReason}</p></section>}
    </aside></div>
    <p className="admin-fine-print">Concept project: listings are fictional</p>
  </div>;
}
