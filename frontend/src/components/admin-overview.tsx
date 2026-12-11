"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { adminRequest, requestMessage } from "@/lib/admin-client";
import { ArchLoader } from "./arch-loader";

const metrics = [
  { label: "Agents", path: "/api/v1/admin/agents?pageSize=1", href: "/admin/agents", note: "All agent accounts" },
  { label: "Active, activated agents", path: "/api/v1/admin/agents?pageSize=1&accountStatus=ACTIVE&activated=true", href: "/admin/agents?accountStatus=ACTIVE&activated=true", note: "Eligible to sign in" },
  { label: "Properties", path: "/api/v1/admin/properties?pageSize=1", href: "/admin/properties", note: "All statuses, including archived" },
  { label: "Awaiting review", path: "/api/v1/admin/properties?pageSize=1&status=PENDING_REVIEW", href: "/admin/review-queue", note: "Pending review listings" },
  { label: "Inquiries", path: "/api/v1/admin/inquiries?pageSize=1", href: "/admin/inquiries", note: "All inquiry types and statuses" },
];

type Metric = {
  value?: number;
  error?: string;
};

export function AdminOverview() {
  const [results, setResults] = useState<Record<string, Metric>>({});
  const [revision, setRevision] = useState(0);
  const loading = metrics.some(metric => !results[metric.label]);
  useEffect(() => {
    const controller = new AbortController();
    for (const metric of metrics) {
      adminRequest<{
        data: unknown[];
        pagination: {
          total: number;
        };
      }>(metric.path, undefined, controller.signal)
        .then(({ payload }) => {
          if (!Number.isSafeInteger(payload.pagination?.total) || payload.pagination.total < 0)
            throw new Error("Invalid count");
          if (!controller.signal.aborted)
            setResults(previous => ({ ...previous, [metric.label]: { value: payload.pagination.total } }));
        }).catch(error => {
          if (!controller.signal.aborted)
            setResults(previous => ({ ...previous, [metric.label]: { error: requestMessage(error) } }));
        });
    }
    return () => controller.abort();
  }, [revision]);
  return <>
    <div className="admin-section-heading">
      <h2>Agency at a glance</h2>
      <button
      className="admin-button secondary"
      type="button"
      disabled={loading}
      onClick={() => { setResults({}); setRevision(value => value + 1); }}
    >
        {loading && <ArchLoader label="Refreshing counts" />}Refresh counts</button>
    </div>
    <div className="admin-metrics" aria-live="polite" aria-busy={loading}>
      {metrics.map(metric => <Link className="admin-metric admin-metric-link" key={metric.label} href={metric.href}>
        <h3>
          {metric.label}
        </h3>
        <strong>
          {results[metric.label]?.error ? "Unavailable" : results[metric.label]?.value?.toLocaleString("en-NG") ?? <ArchLoader label={`Loading ${metric.label.toLowerCase()}`} />}
        </strong>
        <p>
          {results[metric.label]?.error ?? metric.note} <span aria-hidden="true">↗</span>
        </p>
      </Link>)}
    </div>
    <div className="admin-overview-columns">
      <section className="admin-card">
        <p className="admin-eyebrow">AVAILABLE NOW</p>
        <h2>Manage your team</h2>
        <p>Create agent accounts, review activation, resend invitations and manage account access.</p>
        <Link className="admin-button" href="/admin/agents">Open agent management <span aria-hidden="true">↗</span>
        </Link>
      </section>
      <section className="admin-card">
        <p className="admin-eyebrow">AVAILABLE NOW</p>
        <h2>Properties & reviews</h2>
        <p>Browse agency listings and decide on complete submissions awaiting review.</p>
        <div className="admin-actions">
          <Link className="admin-button" href="/admin/review-queue">Open review queue</Link>
          <Link className="admin-button secondary" href="/admin/properties">All properties</Link>
        </div>
        <p className="admin-fine-print">Inquiries, settings and audit browsing remain later frontend work. Counts above are loaded independently and may change between requests.</p>
      </section>
    </div>
  </>;
}
