"use client";

import Link from "next/link";
import { formatPropertyLocation } from "@/lib/property-location";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { agentRequest, agentError, AgentRequestError } from "@/lib/agent-client";
import { lifecycleActions, propertyPrice, propertyTypes, statuses, type Inventory, type LifecycleAction, type PrivateProperty } from "@/lib/agent-properties";
import { ArchLoader } from "./arch-loader";
import { ToastNotice, useConfirmation } from "./portal-feedback";
import { AutoFilterForm } from "./auto-filter-form";
import { notifyError, notifySuccess } from "@/lib/action-notifications";
import { runConfirmedPropertyDeletion } from "@/lib/confirmed-property-deletion";

export function AgentInventory({ query }: {
  query: string;
}) {
  const router = useRouter();
  const confirmation = useConfirmation();
  const [result, setResult] = useState<Inventory | null>(null);
  const [error, setError] = useState("");
  const [actionError, setActionError] = useState("");
  const [notice, setNotice] = useState("");
  const [duplicating, setDuplicating] = useState<string | null>(null);
  const [changing, setChanging] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const actionPending = useRef(false);
  const [revision, setRevision] = useState(0);
  const params = new URLSearchParams(query);
  const hasActiveFilters = Boolean(params.get("status") || params.get("rejectedOnly") === "true"
    || (params.get("sort") && params.get("sort") !== "updated_desc"));
  useEffect(() => {
    const controller = new AbortController();
    queueMicrotask(() => {
      if (!controller.signal.aborted) {
        setResult(null);
        setError("");
      }
    });
    agentRequest<Inventory>(`/api/v1/agent/properties?${query}`, undefined, controller.signal).then(({ payload }) => {
      if (!controller.signal.aborted)
        setResult(payload);
    }).catch(caught => {
      if (!controller.signal.aborted)
        setError(agentError(caught));
    });
    return () => controller.abort();
  }, [query, revision]);
  function reload() { setResult(null); setError(""); setActionError(""); setRevision(value => value + 1); }
  function pageHref(page: number) { const next = new URLSearchParams(query); next.set("page", String(page)); return `/agent/properties?${next}`; }
  async function duplicate(property: PrivateProperty) {
    if (actionPending.current)
      return;
    actionPending.current = true;
    setDuplicating(property.id);
    setActionError("");
    try {
      const { payload } = await agentRequest<{
        data: PrivateProperty;
      }>(`/api/v1/agent/properties/${property.id}/duplicates`, { method: "POST", body: {} });
      notifySuccess("A private draft was created from the property.", "Property duplicated");
      router.push(`/agent/properties/${payload.data.id}?duplicated=1`);
    } catch (caught) {
      setActionError(agentError(caught));
      notifyError("Could not confirm duplication. Check My properties before trying again.", "Duplication unconfirmed");
      actionPending.current = false;
      setDuplicating(null);
    }
  }
  async function changeStatus(property: PrivateProperty, action: LifecycleAction) {
    if (actionPending.current || changing)
      return;
    if (!await confirmation.ask(action.title, action.message, action.label))
      return;
    if (actionPending.current)
      return;
    actionPending.current = true;
    setChanging(property.id);
    setActionError("");
    setNotice("");
    try {
      await agentRequest(`/api/v1/agent/properties/${property.id}/status`, { method: "PATCH", body: { status: action.status }, etag: property.etag });
      setNotice(action.success);
      window.dispatchEvent(new Event("agent-properties-changed"));
      reload();
    } catch (caught) {
      notifyError("Could not confirm the status change. Refresh the inventory before retrying.", "Status update unconfirmed");
      setActionError(caught instanceof AgentRequestError && [409, 412, 428].includes(caught.status)
        ? `${agentError(caught)} Refresh the inventory before trying again.`
        : agentError(caught));
    } finally {
      actionPending.current = false;
      setChanging(null);
    }
  }
  async function remove(property: PrivateProperty) {
    if (actionPending.current || !property.canPermanentlyDelete)
      return;
    const name = property.content.title?.trim() || "Untitled property";
    setActionError("");
    await runConfirmedPropertyDeletion({
      pending: actionPending,
      confirm: () => confirmation.ask(
        "Permanently delete property?",
        `Permanently delete ${property.reference} — ${name}? This cannot be undone. Archive keeps a property record; this action removes the draft and schedules its images for cleanup.`,
        "Permanently delete",
      ),
      setPending: pending => setDeleting(pending ? property.id : null),
      remove: () => agentRequest(`/api/v1/agent/properties/${property.id}`, { method: "DELETE", etag: property.etag }),
      onDeleted: () => {
        notifySuccess(`${property.reference} was permanently deleted.`, "Property deleted");
        window.dispatchEvent(new Event("agent-properties-changed"));
        if (result?.data.length === 1 && result.pagination.page > 1)
          router.replace(pageHref(result.pagination.page - 1));
        else
          reload();
        router.refresh();
      },
      onError: caught => {
        notifyError("Deletion was not confirmed. Refresh the inventory before trying again.", "Property deletion unconfirmed");
        setActionError(caught instanceof AgentRequestError && [409, 412, 428].includes(caught.status)
          ? `${agentError(caught)} Refresh the inventory to check current eligibility before trying again.`
          : agentError(caught));
      },
    });
  }
  return <>
    {confirmation.element}
    <ToastNotice message={notice} onDismiss={() => setNotice("")} />
    <div className="admin-page-heading">
      <div>
        <p className="admin-eyebrow">YOUR PORTFOLIO</p>
        <h1>My properties</h1>
        <p>Manage your drafts and keep track of every listing.</p>
      </div>
      <Link className="admin-button" href="/agent/properties/new">+ Create property</Link>
    </div>
    {actionError && <div className="admin-alert error" role="alert">
      <p>
        {actionError}
      </p>
      <button className="admin-button secondary" type="button" onClick={reload}>Refresh inventory</button>
    </div>}
    <section className="admin-card admin-roster" aria-label="Property inventory">
      <AutoFilterForm
      className="admin-filters"
      mobileFilters
      action="/agent/properties"
      query={query}
      clearClassName="admin-text-link"
    >
      <div className="admin-field">
          <label htmlFor="property-status">Status</label>
          <select name="status" id="property-status" defaultValue={params.get("status") ?? ""}>
            <option value="">All statuses</option>
            {Object.entries(statuses).map(([value, label]) => <option value={value} key={value}>
              {label}
            </option>)}
          </select>
        </div>
      <div className="admin-field">
          <label htmlFor="property-sort">Sort by</label>
          <select name="sort" id="property-sort" defaultValue={params.get("sort") ?? "updated_desc"}>
            <option value="updated_desc">Recently updated</option>
            <option value="created_desc">Newest created</option>
          </select>
        </div>
      <label className="agent-check agent-filter-check">
          <input type="checkbox" name="rejectedOnly" value="true" defaultChecked={params.get("rejectedOnly") === "true"} />Returned with feedback</label>
      </AutoFilterForm>
      {error ? <div className="admin-state" role="alert">
        <h2>Could not load properties</h2>
        <p>
          {error}
        </p>
        <button className="admin-button secondary" type="button" onClick={reload}>Retry</button>
      </div> : !result ? <div className="admin-state" role="status">
        <ArchLoader label="Loading your properties" />
        <p>Loading your properties…</p>
      </div> : <>
        <div className="admin-table-summary">
          <span>
            {result.pagination.total.toLocaleString("en-NG")} matching {result.pagination.total === 1 ? "property" : "properties"}
          </span>
          <button className="admin-text-link" type="button" onClick={reload}>Refresh</button>
        </div>
        {!result.data.length ? <div className="admin-state agent-inventory-empty">
          <h2>
            {result.pagination.total ? "No properties on this page"
              : hasActiveFilters ? "No properties match these filters" : "No properties yet"}
          </h2>
          <p>{result.pagination.total ? "Return to the first page to see your properties."
            : hasActiveFilters ? "Try different criteria or clear the filters to see all your properties."
              : "Create a private draft to start your portfolio."}</p>
          <div className="agent-inventory-empty-actions">
            {result.pagination.page > 1 && result.pagination.total > 0
              ? <Link className="admin-button secondary" href={pageHref(1)}>Return to first page</Link>
              : hasActiveFilters
                ? <Link className="admin-button secondary" href="/agent/properties">Clear filters</Link>
                : <Link className="admin-button" href="/agent/properties/new">Create property</Link>}
            {result.pagination.page > 1 && result.pagination.total > 0 && hasActiveFilters
              && <Link className="admin-button secondary" href="/agent/properties">Clear filters</Link>}
          </div>
        </div> : <ul className="agent-property-list">
          {result.data.map(property => <li key={property.id} className="agent-property-row">
            <div className="agent-property-copy">
              <p className="agent-reference">
                {property.reference}
              </p>
              <h2>
                {property.content.title || "Untitled property"}
              </h2>
              <p>
                {property.content.propertyType ? propertyTypes[property.content.propertyType] : "Type not set"} <span aria-hidden="true">·</span> {formatPropertyLocation(property.content.neighbourhood, property.content.city, property.content.state) || "Location not set"}
              </p>
              <p className="agent-property-price">
                {propertyPrice(property.content)}
                {property.content.negotiable && <span className="info-badge info-badge--negotiable">Negotiable</span>}
              </p>
              {property.rejectionReason && <p className="agent-rejection">Returned with feedback: {property.rejectionReason}
              </p>}
              <p className="admin-fine-print">Updated {new Date(property.updatedAt).toLocaleDateString("en-NG", { timeZone: "Africa/Lagos" })}
              </p>
            </div>
            <div className="agent-property-controls">
              <span className={`admin-badge ${property.status === "PUBLISHED" ? "positive" : ""}`}>
                {statuses[property.status]}
              </span>
              <div className="agent-row-actions">
                {(["DRAFT", "PUBLISHED", "UNDER_OFFER"].includes(property.status)) && <Link className="admin-button secondary" href={`/agent/properties/${property.id}`}>
                  {property.status === "DRAFT" ? property.rejectionReason ? "Correct & resubmit" : "Edit draft" : "Edit listing"}
                </Link>}
                <Link className="admin-button secondary" href={`/agent/properties/${property.id}/preview`}>Preview</Link>
                {lifecycleActions(property).map(item => <button
          key={item.status}
          className="admin-button secondary"
          type="button"
          disabled={changing !== null || duplicating !== null || deleting !== null}
          onClick={() => void changeStatus(property, item)}
        >
                  {changing === property.id ? "Working..." : item.label}
                </button>)}
                <button
          className="admin-button secondary"
          type="button"
          disabled={duplicating !== null || changing !== null || deleting !== null}
          onClick={() => void duplicate(property)}
          aria-label={`Duplicate ${property.reference}`}
        >
                  {duplicating === property.id ? <>
                    <ArchLoader label="Duplicating property" />Duplicating...</> : "Duplicate"}
                </button>
                {property.canPermanentlyDelete && <button
          className="admin-button secondary admin-button-danger"
          type="button"
          disabled={duplicating !== null || changing !== null || deleting !== null}
          onClick={() => void remove(property)}
          aria-label={`Permanently delete ${property.reference}`}
        >
                  {deleting === property.id ? "Deleting..." : "Permanently delete"}
                </button>}
              </div>
            </div>
          </li>)}
        </ul>}
        <nav className="admin-pagination" aria-label="Property inventory pages">
          <span>Page {result.pagination.page} of {Math.max(1, result.pagination.totalPages)}
          </span>
          <div>
            {result.pagination.page > 1 && <Link className="admin-button secondary" href={pageHref(result.pagination.page - 1)}>Previous</Link>}
            {result.pagination.page < result.pagination.totalPages && <Link className="admin-button secondary" href={pageHref(result.pagination.page + 1)}>Next</Link>}
          </div>
        </nav>
      </>}
    </section>
    <p className="admin-fine-print">Duplicates start as private drafts with a new reference. Images, inquiries and publication history are not copied.</p>
  </>;
}
