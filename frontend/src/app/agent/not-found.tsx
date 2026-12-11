import Link from "next/link";

export default function AgentNotFound() { return <section className="admin-card"><h1>Property unavailable</h1><p>This property could not be found in your workspace.</p><Link className="admin-button secondary" href="/agent/properties">My properties</Link></section>; }
