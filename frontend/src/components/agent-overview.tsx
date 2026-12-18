"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { agentRequest, agentError } from "@/lib/agent-client";
import { statuses, type PropertyStatus } from "@/lib/agent-properties";
import { inquiryDetailHref } from "@/lib/inquiries";
import { ArchLoader } from "./arch-loader";
import { ArchMark } from "./site";

type Dashboard = {
  countsByStatus: Record<Exclude<PropertyStatus, "ARCHIVED">, number>;
  rejectedCount: number;
  latestInquiries: {
    id: string;
    name: string | null;
    message: string | null;
    status: "NEW" | "CONTACTED" | "VIEWING_SCHEDULED" | "CLOSED";
    createdAt: string;
    propertySnapshot: {
      title: string | null;
      reference: string;
    } | null;
  }[];
};

const inquiryStatuses = { NEW: "New", CONTACTED: "Contacted", VIEWING_SCHEDULED: "Viewing scheduled", CLOSED: "Closed" };

export function AgentOverview({ name }: {
  name: string;
}) {
  const [data, setData] = useState<Dashboard | null>(null);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    agentRequest<{
      data: Dashboard;
    }>("/api/v1/agent/dashboard", undefined, controller.signal).then(({ payload }) => {
      if (!controller.signal.aborted)
        setData(payload.data);
    }).catch(caught => {
      if (!controller.signal.aborted)
        setError(agentError(caught));
    });
    return () => controller.abort();
  }, [revision]);
  useEffect(() => {
    const refresh = () => { setData(null); setError(""); setRevision(value => value + 1); };
    window.addEventListener("agent-properties-changed", refresh);
    return () => window.removeEventListener("agent-properties-changed", refresh);
  }, []);
  return <>
    <div className="admin-page-heading agent-overview-heading">
      <div>
        <p className="admin-eyebrow">YOUR WORKSPACE</p>
        <h1>Welcome back, {name.split(" ")[0]}
        </h1>
        <p>See where your listings stand and follow up with people who have contacted you.</p>
      </div>
      <Link className="admin-button" href="/agent/properties/new">+ Create property</Link>
    </div>
    <div className="admin-section-heading">
      <h2>Your listings at a glance</h2>
      <button
      className="admin-button secondary"
      type="button"
      disabled={!data && !error}
      onClick={() => { setData(null); setError(""); setRevision(value => value + 1); }}
    >Refresh</button>
    </div>
    {error ? <section className="admin-card admin-state" role="alert">
      <h2>Overview unavailable</h2>
      <p>
        {error}
      </p>
    </section> : <div className="admin-metrics agent-metrics" aria-busy={!data}>
      {[...Object.entries(statuses).filter(([status]) => status !== "ARCHIVED"), ["REJECTED", "Rejected"]].map(([status, label]) => <Link
      className="admin-metric agent-metric"
      key={status}
      href={`/agent/properties?${status === "REJECTED" ? "status=DRAFT&rejectedOnly=true" : `status=${status}`}`}
    >
        <h3>
          {label}
        </h3>
        <strong>
          {data ? (status === "REJECTED" ? data.rejectedCount : data.countsByStatus[status as Exclude<PropertyStatus, "ARCHIVED">]).toLocaleString("en-NG") : <ArchLoader label={`Loading ${label.toLowerCase()} count`} />}
        </strong>
        <p>
          {status === "REJECTED" ? "Drafts returned with feedback" : "View listings"} <span aria-hidden="true">↗</span>
        </p>
      </Link>)}
    </div>}
    <div className="agent-overview-columns">
      <section className="admin-card">
        <div className="admin-section-heading">
          <h2>Recent inquiries</h2>
          <Link className="admin-text-link" href="/agent/inquiries">View all inquiries ↗</Link>
        </div>
        <p className="admin-fine-print">Two most recent inquiries for properties currently assigned to you.</p>
      {error ? <p>Inquiries are unavailable until the overview can be refreshed.</p> : !data ? <div className="admin-loading" role="status">
          <ArchLoader label="Loading recent inquiries" />
        </div> : !data.latestInquiries.length ? <div className="agent-empty">
          <h3>No inquiries yet</h3>
          <p>New property inquiries will appear here.</p>
        </div> : <ul className="agent-inquiries">
          {data.latestInquiries.map(inquiry => <li key={inquiry.id}><Link href={inquiryDetailHref("agent", inquiry.id)} aria-label={`View inquiry from ${inquiry.name ?? "a visitor"}`}>
            <div className="agent-inquiry-heading">
              <strong>
                {inquiry.name ?? "Contact details removed"}
              </strong>
              <span className="admin-badge">
                {inquiryStatuses[inquiry.status]}
              </span>
            </div>
            <p>
              {inquiry.propertySnapshot?.title ?? "Untitled property"} <span className="agent-reference">
                {inquiry.propertySnapshot?.reference}
              </span>
            </p>
            <p className="agent-inquiry-message">
              {inquiry.message ?? "Personal information has been removed."}
            </p>
            <time dateTime={inquiry.createdAt}>
              {new Date(inquiry.createdAt).toLocaleDateString("en-NG", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Lagos" })}
            </time>
          </Link></li>)}
        </ul>}
    </section>
      <section className="admin-card agent-draft-intro">
        <ArchMark title="" />
        <p className="admin-eyebrow">NEXT STEPS</p>
        <h2>Keep your portfolio moving.</h2>
        <p>Continue a draft, review feedback, or create a new property for administrator review.</p>
        <div className="agent-overview-links">
          <Link className="admin-button" href="/agent/properties">View my properties <span aria-hidden="true">↗</span>
          </Link>
          <Link className="admin-text-link" href="/agent/profile">Update my public profile ↗</Link>
        </div>
      </section>
    </div>
  </>;
}
