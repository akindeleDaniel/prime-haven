"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { agentRequest, agentError } from "@/lib/agent-client";
import { statuses, type PropertyStatus } from "@/lib/agent-properties";
import { ArchLoader } from "./arch-loader";
import { ArchMark } from "./site";
type Dashboard = {
  countsByStatus: Record<PropertyStatus, number>; rejectedCount: number;
  latestInquiries: { id: string; name: string | null; message: string | null; status: "NEW" | "CONTACTED" | "VIEWING_SCHEDULED" | "CLOSED"; createdAt: string; propertySnapshot: { title: string | null; reference: string } | null }[];
};
const inquiryStatuses = { NEW: "New", CONTACTED: "Contacted", VIEWING_SCHEDULED: "Viewing scheduled", CLOSED: "Closed" };
export function AgentOverview({ name }: { name: string }) {
  const [data, setData] = useState<Dashboard | null>(null);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    agentRequest<{ data: Dashboard }>("/api/v1/agent/dashboard", undefined, controller.signal).then(({ payload }) => { if (!controller.signal.aborted) setData(payload.data); }).catch(caught => { if (!controller.signal.aborted) setError(agentError(caught)); });
    return () => controller.abort();
  }, [revision]);
  useEffect(() => {
    const refresh = () => { setData(null); setError(""); setRevision(value => value + 1); };
    window.addEventListener("agent-properties-changed", refresh);
    return () => window.removeEventListener("agent-properties-changed", refresh);
  }, []);
  return <>
    <div className="admin-page-heading"><div><p className="admin-eyebrow">YOUR WORKSPACE</p><h1>Overview</h1><p>Welcome back, {name}. Keep your listings moving.</p></div><Link className="admin-button" href="/agent/properties/new">+ Create property</Link></div>
    <div className="admin-section-heading"><h2>Your listings at a glance</h2><button className="admin-button secondary" type="button" disabled={!data && !error} onClick={() => { setData(null); setError(""); setRevision(value => value + 1); }}>Refresh</button></div>
    {error ? <section className="admin-card admin-state" role="alert"><h2>Overview unavailable</h2><p>{error}</p></section> : <div className="admin-metrics agent-metrics" aria-busy={!data}>{[...Object.entries(statuses), ["REJECTED", "Rejected"]].map(([status, label]) => <Link className="admin-metric agent-metric" key={status} href={`/agent/properties?${status === "REJECTED" ? "status=DRAFT&rejectedOnly=true" : `status=${status}`}`}><h3>{label}</h3><strong>{data ? (status === "REJECTED" ? data.rejectedCount : data.countsByStatus[status as PropertyStatus]).toLocaleString("en-NG") : <ArchLoader label={`Loading ${label.toLowerCase()} count`} />}</strong><p>{status === "REJECTED" ? "Drafts returned with feedback" : "View listings"} <span aria-hidden="true">↗</span></p></Link>)}</div>}
    <div className="agent-overview-columns"><section className="admin-card"><div className="admin-section-heading"><h2>Recent inquiries</h2><span className="admin-badge">Management · Later</span></div><p className="admin-fine-print">Latest five inquiries for properties currently assigned to you.</p>
      {error ? <p>Inquiries are unavailable until the overview can be refreshed.</p> : !data ? <div className="admin-loading" role="status"><ArchLoader label="Loading recent inquiries" /></div> : !data.latestInquiries.length ? <div className="agent-empty"><h3>No inquiries yet</h3><p>New property inquiries will appear here.</p></div> : <ul className="agent-inquiries">{data.latestInquiries.map(inquiry => <li key={inquiry.id}><div className="agent-inquiry-heading"><strong>{inquiry.name ?? "Contact details removed"}</strong><span className="admin-badge">{inquiryStatuses[inquiry.status]}</span></div><p>{inquiry.propertySnapshot?.title ?? "Untitled property"} <span className="agent-reference">{inquiry.propertySnapshot?.reference}</span></p><p className="agent-inquiry-message">{inquiry.message ?? "Personal information has been removed."}</p><time dateTime={inquiry.createdAt}>{new Date(inquiry.createdAt).toLocaleDateString("en-NG", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Lagos" })}</time></li>)}</ul>}
    </section><section className="admin-card agent-draft-intro"><ArchMark title="" /><p className="admin-eyebrow">START WITH THE DETAILS</p><h2>A considered listing starts here.</h2><p>Save a draft at any stage, add images and preview your listing before submitting it for administrator review.</p><Link className="admin-button" href="/agent/properties/new">Create a property draft <span aria-hidden="true">↗</span></Link><p className="admin-fine-print">Inquiry management and profile tools are coming later.</p></section></div>
  </>;
}
