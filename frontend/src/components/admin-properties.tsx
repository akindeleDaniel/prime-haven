"use client";

/* eslint-disable @next/next/no-img-element -- Authorized staff delivery URLs bypass the public optimizer cache. */
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { adminRequest, requestMessage, type AgentAccount } from "@/lib/admin-client";
import { adminStatuses, propertyDate, type AdminPropertyList } from "@/lib/admin-properties";
import { propertyPrice } from "@/lib/agent-properties";
import { ArchLoader } from "./arch-loader";
import { AutoFilterForm } from "./auto-filter-form";

export function AdminProperties({ query, reviewQueue = false }: {
  query: string;
  reviewQueue?: boolean;
}) {
  const filterVersion = useRef(0);
  const [result, setResult] = useState<AdminPropertyList | null>(null);
  const [owners, setOwners] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const params = new URLSearchParams(query);
  const base = reviewQueue ? "/admin/review-queue" : "/admin/properties";
  useEffect(() => {
    const controller = new AbortController();
    const version = filterVersion.current;
    adminRequest<AdminPropertyList>(`/api/v1/admin/properties?${query}`, undefined, controller.signal).then(async ({ payload }) => {
      if (controller.signal.aborted || version !== filterVersion.current)
        return;
      setResult(payload);
      const ids = [...new Set(payload.data.map(property => property.ownerId))];
      const names = await Promise.all(ids.map(async (id) => {
        try {
          const { payload: agent } = await adminRequest<{
            data: AgentAccount;
          }>(`/api/v1/admin/agents/${id}`, undefined, controller.signal);
          return [id, agent.data.name] as const;
        } catch {
          return [id, "Agent unavailable"] as const;
        }
      }));
      if (!controller.signal.aborted && version === filterVersion.current)
        setOwners(Object.fromEntries(names));
    }).catch(caught => {
      if (!controller.signal.aborted && version === filterVersion.current)
        setError(requestMessage(caught));
    });
    return () => controller.abort();
  }, [query, revision]);
  function reload() { setResult(null); setOwners({}); setError(""); setRevision(value => value + 1); }
  function pageHref(page: number) { const next = new URLSearchParams(query); next.set("page", String(page)); return `${base}?${next}`; }
  return <>
    <div className="admin-page-heading">
      <div>
        <p className="admin-eyebrow">
          {reviewQueue ? "MODERATION" : "AGENCY PORTFOLIO"}
        </p>
        <h1>
          {reviewQueue ? "Review queue" : "Properties"}
        </h1>
        <p>
          {reviewQueue ? "Review complete submissions in the order they arrived, oldest first." : "Find listings across all agents and statuses."}
        </p>
      </div>
      {!reviewQueue && <Link className="admin-button secondary" href="/admin/review-queue">Open review queue</Link>}
    </div>
    <section className="admin-card admin-roster" aria-label={reviewQueue ? "Pending property reviews" : "Property inventory"}>
      {!reviewQueue && <AutoFilterForm
        className="admin-filters"
        action={base}
        query={query}
        onFilterChange={() => { filterVersion.current++; setResult(null); setError(""); }}
      >
        <div className="admin-field">
          <label htmlFor="admin-property-status">Status</label>
          <select id="admin-property-status" name="status" defaultValue={params.get("status") ?? ""}>
            <option value="">All statuses</option>
            {Object.entries(adminStatuses).map(([value, label]) => <option key={value} value={value}>
              {label}
            </option>)}
          </select>
        </div>
        <div className="admin-field">
          <label htmlFor="admin-property-owner">Assigned agent account ID</label>
          <input
          id="admin-property-owner"
          name="ownerId"
          type="text"
          defaultValue={params.get("ownerId") ?? ""}
          placeholder="From the agent's account details"
          pattern="[0-9a-fA-F-]{36}"
         />
        </div>
        <div className="admin-field">
          <label htmlFor="admin-property-verified">Verified</label>
          <select id="admin-property-verified" name="verified" defaultValue={params.get("verified") ?? ""}>
            <option value="">Any</option>
            <option value="true">Verified</option>
            <option value="false">Not verified</option>
          </select>
        </div>
        <div className="admin-field">
          <label htmlFor="admin-property-featured">Featured</label>
          <select id="admin-property-featured" name="featured" defaultValue={params.get("featured") ?? ""}>
            <option value="">Any</option>
            <option value="true">Featured</option>
            <option value="false">Not featured</option>
          </select>
        </div>
        <div className="admin-field">
          <label htmlFor="admin-property-sort">Sort by</label>
          <select id="admin-property-sort" name="sort" defaultValue={params.get("sort") ?? "updated_desc"}>
            <option value="updated_desc">Recently updated</option>
            <option value="submitted_asc">Oldest submission</option>
          </select>
        </div>
        <Link className="admin-text-link" href={base}>Clear</Link>
      </AutoFilterForm>}
      {error ? <div className="admin-state" role="alert">
        <h2>Could not load properties</h2>
        <p>
          {error}
        </p>
        <button className="admin-button secondary" type="button" onClick={reload}>Retry</button>
      </div> : !result ? <div className="admin-state admin-loading" role="status">
        <ArchLoader label="Loading properties" /> Loading properties…</div> : <>
        <div className="admin-table-summary">
          <span>
            {result.pagination.total.toLocaleString("en-NG")} {reviewQueue ? "awaiting review" : "matching properties"}
          </span>
          <button className="admin-text-link" type="button" onClick={reload}>Refresh</button>
        </div>
        {!result.data.length ? <div className="admin-state">
          <h2>
            {reviewQueue ? "No properties awaiting review" : "No matching properties"}
          </h2>
          <p>
            {reviewQueue ? "New complete submissions will appear here." : "Adjust the filters to find a listing."}
          </p>
          {result.pagination.page > 1 && <Link className="admin-text-link" href={pageHref(1)}>Return to the first page</Link>}
        </div> : <div className="admin-table-scroll" tabIndex={0} role="region" aria-label="Properties table">
          <table className="admin-table">
            <thead>
              <tr>
                <th scope="col">Property</th>
                <th scope="col">Assigned agent</th>
                <th scope="col">Price</th>
                <th scope="col">Status</th>
                <th scope="col">Dates</th>
                <th scope="col">Review</th>
              </tr>
            </thead>
            <tbody>
              {result.data.map(property => {
          const cover = property.gallery.find(image => image.isCover);
          return <tr key={property.id}>
                <td>
                  <div className="admin-property-cell">
                    {cover ? <img src={cover.url} alt={cover.altText || cover.caption} width={88} height={66} loading="lazy" referrerPolicy="no-referrer" /> : <span className="admin-property-placeholder">No cover</span>}
                    <span>
                      <small>
                        {property.reference}
                      </small>
                      <Link className="admin-agent-name" href={`/admin/properties/${property.id}`}>
                        {property.content.title || "Untitled property"}
                      </Link>
                      <small>
                        {[property.content.neighbourhood, property.content.city, property.content.state].filter(Boolean).join(", ") || "Location not set"}
                      </small>
                    </span>
                  </div>
                </td>
                <td>
                  {owners[property.ownerId] ? <Link className="admin-text-link" href={`/admin/agents/${property.ownerId}`}>
                    {owners[property.ownerId]}
                  </Link> : "Loading agent…"}
                </td>
                <td>
                  {propertyPrice(property.content)}
                </td>
                <td>
                  <span className={`admin-badge${property.status === "PUBLISHED" ? " positive" : ""}`}>
                    {adminStatuses[property.status]}
                  </span>
                  {property.featured && <span className="admin-badge positive">Featured</span>}
                </td>
                <td>
                  <div className="admin-property-dates">
                    {!property.submittedAt && <span>
                      <b>Created</b>
                      {propertyDate(property.createdAt)}
                    </span>}
                    {property.submittedAt && <span>
                      <b>Submitted</b>
                      {propertyDate(property.submittedAt)}
                    </span>}
                    {property.publishedAt && <span>
                      <b>Published</b>
                      {propertyDate(property.publishedAt)}
                    </span>}
                    {property.archivedAt && <span>
                      <b>Archived</b>
                      {propertyDate(property.archivedAt)}
                    </span>}
                    <span>
                      <b>Updated</b>
                      {propertyDate(property.updatedAt)}
                    </span>
                  </div>
                </td>
                <td>
                  <Link className="admin-text-link admin-property-action" href={`/admin/properties/${property.id}`}>
                    {property.status === "PENDING_REVIEW" ? "Review →" : "Details →"}
                  </Link>
                </td>
              </tr>;
        })}
            </tbody>
          </table>
        </div>}
        <nav className="admin-pagination" aria-label="Property list pages">
          <span>Page {result.pagination.page} of {Math.max(1, result.pagination.totalPages)}
          </span>
          <div>
            {result.pagination.page > 1 && <Link className="admin-button secondary" href={pageHref(result.pagination.page - 1)}>Previous</Link>}
            {result.pagination.page < result.pagination.totalPages && <Link className="admin-button secondary" href={pageHref(result.pagination.page + 1)}>Next</Link>}
          </div>
        </nav>
      </>}
    </section>
  </>;
}
