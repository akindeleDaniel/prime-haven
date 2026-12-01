import type { Metadata } from "next";
import Link from "next/link";
import { ArchMark } from "@/components/site";
import { StaffSignOut } from "@/components/staff-sign-out";
import { requireStaffRole } from "@/lib/server/portal-auth";

export const metadata: Metadata = { title: "Agent Portal", robots: { index: false, follow: false, nocache: true } };

export default async function AgentPortalPage() {
  const user = await requireStaffRole("AGENT");
  return <main className="staff-portal"><header className="staff-portal-header"><Link className="staff-brand" href="/"><ArchMark title="" /><span>PRIME HAVEN<small>PROPERTIES</small></span></Link><span className="staff-portal-label">AGENT WORKSPACE</span><div className="staff-portal-account"><span>{user.name}</span><StaffSignOut /></div></header><section className="staff-portal-content"><p className="staff-kicker">AGENT WORKSPACE <span>·</span> PRIVATE</p><h1>Welcome, <em>{user.name.split(" ")[0]}.</em></h1><p className="staff-form-intro">Your agent workspace is ready.</p><div className="staff-placeholder"><ArchMark title="" /><div><h2>Your workspace is being prepared.</h2><p>Property and inquiry tools will appear here as they become available.</p></div></div></section><footer className="staff-portal-footer">Prime Haven Properties <span>·</span> Concept project: listings are fictional</footer></main>;
}
