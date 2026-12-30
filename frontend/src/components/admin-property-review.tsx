"use client";

/* eslint-disable @next/next/no-img-element -- Authorized staff delivery URLs bypass the public optimizer cache. */
import Link from "next/link";
import { formatPropertyLocation } from "@/lib/property-location";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { adminRequest, AdminRequestError, requestMessage, type AgentAccount, type Pagination } from "@/lib/admin-client";
import { adminStatuses, propertyDate, type AdminProperty } from "@/lib/admin-properties";
import { propertyPrice, propertyTypes } from "@/lib/agent-properties";
import { ArchLoader } from "./arch-loader";
import { ToastNotice, useConfirmation } from "./portal-feedback";
import { amenityIconKey, OutlineIcon } from "./property-icons";
import { propertyAttributes } from "@/lib/property-attributes";
import { notifyError } from "@/lib/action-notifications";

export function AdminPropertyReview({ id }: {
  id: string;
}) {
  const confirmation = useConfirmation();
  const [property, setProperty] = useState<AdminProperty | null>(null);
  const [etag, setEtag] = useState<string | null>(null);
  const [agent, setAgent] = useState<AgentAccount | null>(null);
  const [error, setError] = useState("");
  const [actionError, setActionError] = useState("");
  const [notice, setNotice] = useState("");
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState("");
  const [unpublishReason, setUnpublishReason] = useState("");
  const [unpublishError, setUnpublishError] = useState("");
  const [panel, setPanel] = useState<"unpublish" | "reassign" | null>(null);
  const [eligibleAgents, setEligibleAgents] = useState<AgentAccount[]>([]);
  const [agentsError, setAgentsError] = useState("");
  const [agentsLoading, setAgentsLoading] = useState(false);
  const [newOwnerId, setNewOwnerId] = useState("");
  const [ownerError, setOwnerError] = useState("");
  const [pending, setPending] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [revision, setRevision] = useState(0);
  const inFlight = useRef(false);
  useEffect(() => {
    const controller = new AbortController();
    adminRequest<{
      data: AdminProperty;
    }>(`/api/v1/admin/properties/${id}`, undefined, controller.signal).then(async ({ payload, etag: headerEtag }) => {
      if (controller.signal.aborted)
        return;
      setProperty(payload.data);
      setEtag(headerEtag ?? payload.data.etag);
      try {
        const { payload: owner } = await adminRequest<{
          data: AgentAccount;
        }>(`/api/v1/admin/agents/${payload.data.ownerId}`, undefined, controller.signal);
        if (!controller.signal.aborted)
          setAgent(owner.data);
      } catch {
        if (!controller.signal.aborted)
          setAgent(null);
      }
    }).catch(caught => {
      if (!controller.signal.aborted)
        setError(requestMessage(caught));
    });
    return () => controller.abort();
  }, [id, revision]);
  function reload() { setProperty(null); setAgent(null); setEtag(null); setError(""); setActionError(""); setBlocked(false); setNotice(""); setPanel(null); setRevision(value => value + 1); }
  async function applyAction(path: "status" | "badges" | "owner", body: object, title: string, message: string, label: string, success: string) {
    if (inFlight.current || !property || !etag || blocked)
      return;
    if (!await confirmation.ask(title, message, label))
      return;
    if (inFlight.current)
      return;
    inFlight.current = true;
    setPending(true);
    setActionError("");
    setUnpublishError("");
    setOwnerError("");
    setNotice("");
    try {
      const { payload, etag: nextEtag } = await adminRequest<{
        data: AdminProperty;
      }>(`/api/v1/admin/properties/${id}/${path}`, { method: "PATCH", body, etag });
      setProperty(payload.data);
      setEtag(nextEtag ?? payload.data.etag);
      setNotice(success);
      setPanel(null);
      if (path === "owner") {
        const selected = eligibleAgents.find(candidate => candidate.id === payload.data.ownerId);
        setAgent(selected ?? null);
        setNewOwnerId("");
      }
      if (path === "status")
        setUnpublishReason("");
    } catch (caught) {
      const stale = caught instanceof AdminRequestError && [412, 428].includes(caught.status);
      notifyError("Could not confirm the property action. Load the latest details before retrying.", "Property action unconfirmed");
      setActionError(stale ? "This property changed. Load the latest version before continuing." : requestMessage(caught));
      if (stale)
        setBlocked(true);
      if (caught instanceof AdminRequestError) {
        setUnpublishError(caught.fields.find(field => field.path === "reason")?.message ?? "");
        setOwnerError(caught.fields.find(field => field.path === "ownerId")?.message ?? "");
      }
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }
  async function loadEligibleAgents() {
    setPanel("reassign");
    setAgentsLoading(true);
    setAgentsError("");
    setEligibleAgents([]);
    try {
      const results: AgentAccount[] = [];
      for (let page = 1; ; page++) {
        const { payload } = await adminRequest<{
          data: AgentAccount[];
          pagination: Pagination;
        }>(`/api/v1/admin/agents?accountStatus=ACTIVE&activated=true&sort=name_asc&pageSize=50&page=${page}`);
        results.push(...payload.data.filter(candidate => candidate.id !== property?.ownerId));
        if (page >= payload.pagination.totalPages)
          break;
      }
      setEligibleAgents(results);
    } catch (caught) {
      setAgentsError(requestMessage(caught));
    } finally {
      setAgentsLoading(false);
    }
  }
  async function moderate(status: "PUBLISHED" | "DRAFT", event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    if (inFlight.current || !property || property.status !== "PENDING_REVIEW" || !etag || blocked)
      return;
    const trimmed = reason.trim();
    if (status === "DRAFT" && trimmed.length < 10) {
      setReasonError("Give the agent at least 10 characters of specific feedback.");
      return;
    }
    if (!await confirmation.ask(status === "PUBLISHED" ? "Approve property?" : "Reject property?", status === "PUBLISHED" ? `Approve ${property.reference} for public publication?` : `Return ${property.reference} to the agent as a draft with your feedback?`, status === "PUBLISHED" ? "Approve and publish" : "Reject and return"))
      return;
    inFlight.current = true;
    setPending(true);
    setActionError("");
    setReasonError("");
    setNotice("");
    try {
      const { payload, etag: nextEtag } = await adminRequest<{
        data: AdminProperty;
      }>(`/api/v1/admin/properties/${id}/status`, {
        method: "PATCH", body: status === "DRAFT" ? { status, reason: trimmed } : { status }, etag,
      });
      setProperty(payload.data);
      setEtag(nextEtag ?? payload.data.etag);
      setReason("");
      setNotice(status === "PUBLISHED" ? "Property approved and published." : "Property returned to the agent as a draft with your feedback.");
    } catch (caught) {
      notifyError("Could not confirm the review decision. Load the latest details before retrying.", "Review action unconfirmed");
      setActionError(caught instanceof AdminRequestError && [409, 412, 428].includes(caught.status)
        ? "This property changed or is no longer awaiting review. Load the latest version before deciding again."
        : requestMessage(caught));
      if (caught instanceof AdminRequestError && [409, 412, 428].includes(caught.status))
        setBlocked(true);
      if (caught instanceof AdminRequestError)
        setReasonError(caught.fields.find(field => field.path === "reason")?.message ?? "");
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }
  if (error)
    return <section className="admin-card admin-state" role="alert">
      <h1>Property unavailable</h1>
      <p>
        {error}
      </p>
      <button className="admin-button secondary" type="button" onClick={reload}>Retry</button>
    </section>;
  if (!property)
    return <section className="admin-card admin-state" role="status">
      <ArchLoader label="Loading property review" />
      <p>Loading property…</p>
    </section>;
  const content = property.content;
  const attributes = propertyAttributes(content);
  const facts: [
    string,
    string | number | null
  ][] = [
      ["Property type", content.propertyType ? propertyTypes[content.propertyType] : null],
      ["Purpose", content.purpose === "FOR_SALE" ? "For sale" : content.purpose === "FOR_RENT" ? "For rent" : null],
      ["Rental period", content.rentPeriod?.toLowerCase().replaceAll("_", " ") ?? null],
      ["Furnishing", content.furnishing?.toLowerCase().replaceAll("_", " ") ?? null],
      ["Title-document type", content.propertyType === "LAND" ? content.titleDocumentType : null],
      ...attributes.map(attribute => [attribute.label, attribute.value] as [string, string]),
    ];
  const gallery = [...property.gallery].sort((a, b) => Number(b.isCover) - Number(a.isCover) || a.position - b.position);
  return <div className="admin-property-review">
    {confirmation.element}
    <ToastNotice message={notice} onDismiss={() => setNotice("")} />
    <Link className="admin-back-link" href={property.status === "PENDING_REVIEW" ? "/admin/review-queue" : "/admin/properties"}>← Back to {property.status === "PENDING_REVIEW" ? "review queue" : "properties"}
    </Link>
    <div className="admin-page-heading">
      <div>
        <p className="admin-eyebrow">
          {property.reference} · PROPERTY REVIEW</p>
        <h1>
          {content.title || "Untitled property"}
        </h1>
        <p>
          {formatPropertyLocation(content.neighbourhood, content.city, content.state) || "Location not set"}
        </p>
      </div>
      <span className={`admin-badge${property.status === "PUBLISHED" ? " positive" : property.status === "UNDER_OFFER" ? " info-badge--offer" : ""}`}>
        {adminStatuses[property.status]}
      </span>
    </div>
    <div className="admin-property-toolbar">
      <div className="admin-badges">
        {property.verified && <span className="admin-badge positive">Verified</span>}
        {property.featured && <span className="admin-badge info-badge--featured">Featured</span>}
      </div>
      <details className="admin-property-actions" onKeyDown={event => {
      if (event.key === "Escape") {
        event.currentTarget.open = false;
        event.currentTarget.querySelector("summary")?.focus();
      }
    }}>
        <summary className="admin-button secondary">Actions</summary>
        <div className="admin-property-actions-menu" aria-label="Property actions">
          <button
      type="button"
      disabled={pending || blocked || !etag}
      onClick={() => void applyAction("badges", { verified: !property.verified }, property.verified ? "Remove verification?" : "Verify property?", `${property.reference} will ${property.verified ? "lose" : "receive"} its verification badge.`, property.verified ? "Unverify" : "Verify", property.verified ? "Verification removed." : "Property verified.")}
    >
            {property.verified ? "Unverify" : "Verify"}
          </button>
          {(["PUBLISHED", "UNDER_OFFER"].includes(property.status) || property.featured) && <button
      type="button"
      disabled={pending || blocked || !etag}
      onClick={() => void applyAction("badges", { featured: !property.featured }, property.featured ? "Remove from featured?" : "Feature property?", `${property.reference} will ${property.featured ? "lose" : "receive"} its Featured badge. Homepage placement depends on the display count.`, property.featured ? "Remove from featured" : "Feature property", property.featured ? "Removed from featured." : "Property featured.")}
    >
            {property.featured ? "Remove from featured" : "Feature property"}
          </button>}
          {["PUBLISHED", "UNDER_OFFER"].includes(property.status) && <button type="button" disabled={pending || blocked || !etag} onClick={() => { setPanel("unpublish"); setUnpublishError(""); }}>Unpublish</button>}
          <button type="button" disabled={pending || blocked || !etag} onClick={() => void loadEligibleAgents()}>Reassign agent</button>
          <button
      type="button"
      disabled={pending || blocked || !etag}
      onClick={() => void applyAction("status", { status: property.status === "ARCHIVED" ? "DRAFT" : "ARCHIVED" }, property.status === "ARCHIVED" ? "Restore property?" : "Archive property?", property.status === "ARCHIVED" ? `Restore ${property.reference} as a draft for the agent?` : `Archive ${property.reference}? It will leave public discovery.`, property.status === "ARCHIVED" ? "Restore as draft" : "Archive", property.status === "ARCHIVED" ? "Property restored as a draft." : "Property archived.")}
    >
            {property.status === "ARCHIVED" ? "Restore as draft" : "Archive"}
          </button>
        </div>
      </details>
    </div>
    {actionError && <div className="admin-alert error" role="alert">
      <p>
        {actionError}
      </p>
      {blocked && <button className="admin-button secondary" type="button" onClick={reload}>Load latest version</button>}
    </div>}
    {panel === "unpublish" && ["PUBLISHED", "UNDER_OFFER"].includes(property.status) && <section className="admin-card admin-property-action-panel" aria-labelledby="unpublish-heading">
      <h2 id="unpublish-heading">Unpublish listing</h2>
      <p>Return this listing to the agent as a draft. Explain what must be corrected before resubmission.</p>
      <form onSubmit={event => {
      event.preventDefault(); const feedback = unpublishReason.trim(); if (!feedback) {
        setUnpublishError("Give the agent a reason for unpublishing.");
        return;
      } void applyAction("status", { status: "DRAFT", reason: feedback }, "Unpublish property?", `Unpublish ${property.reference} and send your feedback to the agent?`, "Unpublish", "Property unpublished and returned to the agent with feedback.");
    }}>
        <div className="admin-field">
          <label htmlFor="unpublish-reason">Reason for unpublishing</label>
          <textarea
      id="unpublish-reason"
      value={unpublishReason}
      onChange={event => { setUnpublishReason(event.target.value); setUnpublishError(""); }}
      maxLength={1000}
      required
      disabled={pending || blocked}
      aria-invalid={!!unpublishError}
      aria-describedby={unpublishError ? "unpublish-reason-error" : undefined}
     />
          {unpublishError && <small id="unpublish-reason-error" className="admin-field-error">
            {unpublishError}
          </small>}
        </div>
        <div className="admin-actions">
          <button className="admin-button" type="submit" disabled={pending || blocked || !etag || !unpublishReason.trim() || unpublishReason.trim().length > 1000}>Unpublish with reason</button>
          <button className="admin-button secondary" type="button" disabled={pending} onClick={() => setPanel(null)}>Cancel</button>
        </div>
      </form>
    </section>}
    {panel === "reassign" && <section className="admin-card admin-property-action-panel" aria-labelledby="reassign-heading">
      <h2 id="reassign-heading">Reassign property</h2>
      <p>Choose an active, activated agent. The current property version and agent eligibility are checked again when saving.</p>
      {agentsLoading ? <p role="status">Loading eligible agents…</p> : agentsError ? <p className="admin-alert error" role="alert">
        {agentsError} <button className="admin-text-link" type="button" onClick={() => void loadEligibleAgents()}>Retry</button>
      </p> : <form onSubmit={event => {
      event.preventDefault(); if (!newOwnerId) {
        setOwnerError("Choose an agent.");
        return;
      } void applyAction("owner", { ownerId: newOwnerId }, "Reassign property?", `Assign ${property.reference} to ${eligibleAgents.find(candidate => candidate.id === newOwnerId)?.name ?? "the selected agent"}?`, "Reassign", "Property reassigned to the selected agent.");
    }}>
        <div className="admin-field">
          <label htmlFor="new-property-owner">New agent</label>
          <select
      id="new-property-owner"
      value={newOwnerId}
      onChange={event => { setNewOwnerId(event.target.value); setOwnerError(""); }}
      disabled={pending || blocked || eligibleAgents.length === 0}
      required
      aria-invalid={!!ownerError}
      aria-describedby={ownerError ? "new-owner-error" : undefined}
    >
            <option value="">Select an agent</option>
            {eligibleAgents.map(candidate => <option key={candidate.id} value={candidate.id}>
              {candidate.name} ({candidate.email})</option>)}
          </select>
          {ownerError && <small id="new-owner-error" className="admin-field-error">
            {ownerError}
          </small>}
          {eligibleAgents.length === 0 && <small>No other eligible agents are available.</small>}
        </div>
        <div className="admin-actions">
          <button className="admin-button" type="submit" disabled={pending || blocked || !etag || !newOwnerId || newOwnerId === property.ownerId}>Reassign agent</button>
          <button className="admin-button secondary" type="button" disabled={pending} onClick={() => setPanel(null)}>Cancel</button>
        </div>
      </form>}
    </section>}
    <div className="admin-property-review-layout">
      <div>
      <section className="admin-card">
          <p className="admin-eyebrow">LISTING</p>
          <h2>Property details</h2>
          <p className="admin-property-price">
            {propertyPrice(content)}
            {content.negotiable && <span className="admin-badge info-badge--negotiable">Negotiable</span>}
          </p>
          <p className="admin-property-description">
            {content.description || "No description supplied."}
          </p>
          <dl className="admin-property-facts">
            {facts.filter(([, value]) => value !== null).map(([label, value]) => <div key={label}>
              <dt>
                {attributes.find(attribute => attribute.label === label)?.key && <OutlineIcon name={attributes.find(attribute => attribute.label === label)!.key} />}{label}
              </dt>
              <dd>
                {value}
              </dd>
            </div>)}
          </dl>
        </section>
      <section className="admin-card">
          <p className="admin-eyebrow">IMAGES</p>
          <h2>Gallery</h2>
          {gallery.length ? <div className="admin-property-gallery">
            {gallery.map(image => <figure key={image.id}>
              <img
        src={image.url}
        alt={image.altText || image.caption}
        width={image.width}
        height={image.height}
        loading={image.isCover ? "eager" : "lazy"}
        referrerPolicy="no-referrer"
       />
              <figcaption>
                {image.isCover && <span className="admin-badge">Cover image</span>}
                {image.caption}
              </figcaption>
            </figure>)}
          </div> : <p>No images attached.</p>}
        </section>
      <section className="admin-card">
          <p className="admin-eyebrow">FEATURES</p>
          <h2>Amenities</h2>
          {property.amenities.length ? <ul className="admin-property-amenities">
            {property.amenities.map(item => <li key={item.id}>
              <OutlineIcon name={amenityIconKey(item.iconKey)} />{item.name}
            </li>)}
          </ul> : <p>No amenities selected.</p>}
        </section>
    </div>
      <aside>
        <section className="admin-card">
          <p className="admin-eyebrow">ASSIGNMENT</p>
          <h2>Assigned agent</h2>
          {agent ? <>
            <p>
              <Link className="admin-text-link" href={`/admin/agents/${agent.id}`}>
                {agent.name}
              </Link>
            </p>
            <p className="admin-fine-print">
              {agent.accountStatus === "ACTIVE" ? "Active account" : "Deactivated account"}
            </p>
          </> : <p>Agent details unavailable. ID: {property.ownerId}
          </p>}
          <dl className="admin-definition-list">
            <dt>Submitted</dt>
            <dd>
              {propertyDate(property.submittedAt)}
            </dd>
            <dt>First published</dt>
            <dd>
              {propertyDate(property.publishedAt)}
            </dd>
            {property.archivedAt && <>
              <dt>Archived</dt>
              <dd>
                {propertyDate(property.archivedAt)}
              </dd>
            </>}
            <dt>Updated</dt>
            <dd>
              {propertyDate(property.updatedAt)}
            </dd>
            <dt>Created</dt>
            <dd>
              {propertyDate(property.createdAt)}
            </dd>
          </dl>
        </section>
        <section className="admin-card">
          <p className="admin-eyebrow">LOCATION</p>
          <h2>Address & visibility</h2>
          <p>
            {content.exactAddress || "No exact address supplied."}
          </p>
          <p className="admin-fine-print">
            {content.showExactAddress ? "Exact address is marked for public display." : "Exact address is hidden from visitors."}
          </p>
        </section>
        {property.status === "PENDING_REVIEW" && <section className="admin-card" aria-labelledby="moderation-heading">
          <p className="admin-eyebrow">DECISION</p>
          <h2 id="moderation-heading">Moderate submission</h2>
          <p>Approval makes this complete, reviewed record public. Rejection returns it to the agent as a Draft with your feedback.</p>
          {property.missingRequirements.length > 0 && <div className="admin-alert error" role="alert">The record reports missing requirements. Approval will be checked again by the backend.</div>}
          <div className="admin-actions">
            <button className="admin-button" type="button" disabled={pending || blocked || !etag} onClick={() => void moderate("PUBLISHED")}>
              {pending ? "Working…" : "Approve & publish"}
            </button>
          </div>
          <form className="admin-confirm-form" onSubmit={event => void moderate("DRAFT", event)}>
            <div className="admin-field">
              <label htmlFor="review-reason">Reason for rejection</label>
              <textarea
          id="review-reason"
          value={reason}
          onChange={event => { setReason(event.target.value); setReasonError(""); }}
          minLength={10}
          maxLength={1000}
          required
          disabled={pending || blocked}
          aria-invalid={!!reasonError}
          aria-describedby={reasonError ? "review-reason-error" : undefined}
          placeholder="Explain what the agent should correct before resubmitting."
         />
              {reasonError && <small className="admin-field-error" id="review-reason-error">
                {reasonError}
              </small>}
            </div>
            <div className="admin-actions">
              <button className="admin-button secondary" type="submit" disabled={pending || blocked || !etag || reason.trim().length < 10 || reason.trim().length > 1000}>Reject & return to Draft</button>
            </div>
          </form>
        </section>}
        {property.rejectionReason && <section className="admin-card">
          <p className="admin-eyebrow">FEEDBACK</p>
          <h2>Latest return reason</h2>
          <p>
            {property.rejectionReason}
          </p>
        </section>}
      </aside>
    </div>
    <p className="admin-fine-print">Concept project: listings are fictional</p>
  </div>;
}
