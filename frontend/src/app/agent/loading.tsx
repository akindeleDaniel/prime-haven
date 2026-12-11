import { ArchLoader } from "@/components/arch-loader";

export default function AgentLoading() { return <div className="admin-card admin-state" role="status"><ArchLoader label="Loading agent workspace" /><p>Loading workspace…</p></div>; }
