"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { adminRequest, requestMessage, type Pagination } from "@/lib/admin-client";
import { auditActions, auditSubjects, type AuditLog } from "@/lib/audit";
import { ArchLoader } from "./arch-loader";
import { AutoFilterForm } from "./auto-filter-form";

type Result = {
  data: AuditLog[];
  pagination: Pagination;
};

const label = (value: string) => value.toLowerCase().replaceAll("_", " ").replace(/^./, char => char.toUpperCase());

const date = (value: string) => new Date(value).toLocaleString("en-NG", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Lagos" });

export function AuditLogs({ query, filters }: {
  query: string;
  filters: Record<string, string | string[] | undefined>;
}) {
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    queueMicrotask(() => {
      if (!controller.signal.aborted) {
        setResult(null);
        setError("");
      }
    });
    adminRequest<Result>(`/api/v1/admin/audit-logs?${query}`, undefined, controller.signal).then(({ payload }) => {
      if (!controller.signal.aborted) {
        setResult(payload);
        setError("");
      }
    }).catch(caught => {
      if (!controller.signal.aborted)
        setError(requestMessage(caught));
    });
    return () => controller.abort();
  }, [query, revision]);
  function refresh() { setResult(null); setError(""); setRevision(value => value + 1); }
  function pageHref(page: number) {
    const next = new URLSearchParams();
    for (const key of ["actorId", "action", "subjectType", "subjectReference", "fromDate", "toDate", "sort"])
      if (typeof filters[key] === "string")
        next.set(key, filters[key]);
    next.set("page", String(page));
    return `/admin/audit-logs?${next}`;
  }
  return <>
    <div className="admin-page-heading">
      <div>
        <p className="admin-eyebrow">ACTIVITY HISTORY</p>
        <h1>Audit logs</h1>
        <p>Read-only records of significant staff and listing activity.</p>
      </div>
      <button className="admin-button secondary" type="button" onClick={refresh}>Refresh</button>
    </div>
    <section className="admin-card admin-roster">
      <AutoFilterForm
      className="admin-filters"
      mobileFilters
      action="/admin/audit-logs"
      query={query}
      clearClassName="admin-text-link"
    >
      <div className="admin-field">
          <label htmlFor="audit-actor">Actor ID</label>
          <input id="audit-actor" name="actorId" defaultValue={typeof filters.actorId === "string" ? filters.actorId : ""} placeholder="All actors" />
        </div>
      <div className="admin-field">
          <label htmlFor="audit-action">Action</label>
          <select id="audit-action" name="action" defaultValue={typeof filters.action === "string" ? filters.action : ""}>
            <option value="">All actions</option>
            {auditActions.map(action => <option key={action} value={action}>
              {label(action)}
            </option>)}
          </select>
        </div>
      <div className="admin-field">
          <label htmlFor="audit-subject">Subject</label>
          <select id="audit-subject" name="subjectType" defaultValue={typeof filters.subjectType === "string" ? filters.subjectType : ""}>
            <option value="">All subjects</option>
            {auditSubjects.map(subject => <option key={subject} value={subject}>
              {label(subject)}
            </option>)}
          </select>
        </div>
      <div className="admin-field">
          <label htmlFor="audit-reference">Subject reference</label>
          <input
        id="audit-reference"
        name="subjectReference"
        maxLength={120}
        defaultValue={typeof filters.subjectReference === "string" ? filters.subjectReference : ""}
        placeholder="Exact reference"
       />
        </div>
      <div className="admin-field">
          <label htmlFor="audit-from">From date</label>
          <input id="audit-from" type="date" name="fromDate" defaultValue={typeof filters.fromDate === "string" ? filters.fromDate : ""} />
        </div>
      <div className="admin-field">
          <label htmlFor="audit-to">Through date</label>
          <input id="audit-to" type="date" name="toDate" defaultValue={typeof filters.toDate === "string" ? filters.toDate : ""} />
        </div>
      <div className="admin-field">
          <label htmlFor="audit-sort">Order</label>
          <select id="audit-sort" name="sort" defaultValue={filters.sort === "created_asc" ? "created_asc" : "created_desc"}>
            <option value="created_desc">Newest first</option>
            <option value="created_asc">Oldest first</option>
          </select>
        </div>
      </AutoFilterForm>
      {error ? <div className="admin-state" role="alert">
        <h2>Audit logs unavailable</h2>
        <p>
          {error}
        </p>
        <button className="admin-button secondary" type="button" onClick={refresh}>Retry</button>
      </div> : !result ? <div className="admin-state" role="status">
        <ArchLoader label="Loading audit logs" />
      </div> : !result.data.length ? <div className="admin-state">
        <h2>No matching records</h2>
        <p>Try another filter or date range.</p>
      </div> : <>
        <p className="admin-table-summary">
          {result.pagination.total.toLocaleString("en-NG")} records</p>
        <div className="admin-table-scroll audit-desktop-table">
          <table className="admin-table">
            <thead>
              <tr>
                <th scope="col">Time</th>
                <th scope="col">Action</th>
                <th scope="col">Actor</th>
                <th scope="col">Subject</th>
                <th scope="col">Summary</th>
              </tr>
            </thead>
            <tbody>
              {result.data.map(item => <tr key={item.id}>
                <td>
                  <time dateTime={item.createdAt}>
                    {date(item.createdAt)}
                  </time>
                </td>
                <td>
                  {label(item.action)}
                </td>
                <td className="staff-identifier">
                  {item.actorId ?? "System"}
                </td>
                <td>
                  {label(item.subjectType)}
                  <small>
                    {item.subjectReference ?? "—"}
                  </small>
                </td>
                <td>
                  {item.summary}
                </td>
              </tr>)}
            </tbody>
          </table>
        </div>
        <div className="audit-mobile-list" aria-label="Audit records">
          {result.data.map(item => <details className="audit-mobile-card" key={item.id}>
            <summary>
              <span className="audit-mobile-title">{label(item.action)}</span>
              <time dateTime={item.createdAt}>{date(item.createdAt)}</time>
              <span className="audit-mobile-subject">{label(item.subjectType)}{item.subjectReference && <> · {item.subjectReference}</>}</span>
              <span className="audit-mobile-expand" aria-hidden="true" />
            </summary>
            <dl>
              <div><dt>Actor</dt><dd className="audit-mobile-identifier">{item.actorId ?? "System"}</dd></div>
              <div><dt>Subject</dt><dd>{label(item.subjectType)}</dd></div>
              <div><dt>Subject reference</dt><dd className="audit-mobile-identifier">{item.subjectReference ?? "—"}</dd></div>
              <div><dt>Summary</dt><dd>{item.summary}</dd></div>
            </dl>
          </details>)}
        </div>
        <nav className="admin-pagination" aria-label="Audit log pages">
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
