"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { adminRequest, AdminRequestError, deliveryMessage, requestMessage, type AgentAccount, type Pagination, type Delivery } from "@/lib/admin-client";
import { AutoFilterForm } from "./auto-filter-form";

export function AgentBadges({ agent }: {
  agent: AgentAccount;
}) {
  return <div className="admin-badges">
    <span className={`admin-badge ${agent.accountStatus === "ACTIVE" ? "positive" : "muted"}`}>
      {agent.accountStatus === "ACTIVE" ? "Active" : "Deactivated"}
    </span>
    <span className="admin-badge">
      {agent.passwordActivatedAt ? "Activated" : "Not activated"}
    </span>
  </div>;
}

function CreateAgent({ onCreated, onCancel }: {
  onCreated: (agent: AgentAccount, delivery: Delivery) => void;
  onCancel: () => void;
}) {
  const [pending, setPending] = useState(false);
  const [canCreate, setCanCreate] = useState(false);
  const [error, setError] = useState("");
  const [fields, setFields] = useState<Record<string, string>>({});
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || !canCreate)
      return;
    const form = new FormData(event.currentTarget);
    setError("");
    setFields({});
    setPending(true);
    try {
      const { payload } = await adminRequest<{
        data: {
          agent: AgentAccount;
          invitationDelivery: Delivery;
        };
      }>("/api/v1/admin/agents", { method: "POST", body: { name: String(form.get("name")).trim(), email: String(form.get("email")).trim(), phone: String(form.get("phone")).trim() } });
      onCreated(payload.data.agent, payload.data.invitationDelivery);
    } catch (caught) {
      setError(requestMessage(caught));
      if (caught instanceof AdminRequestError)
        setFields(Object.fromEntries(caught.fields.map(field => [field.path, field.message])));
    } finally {
      setPending(false);
    }
  }
  return <section className="admin-card admin-create" aria-labelledby="create-agent-title">
    <h2 id="create-agent-title">Create an agent account</h2>
    <p>The agent chooses their password through the invitation. Creation does not activate the account.</p>
    <form onSubmit={submit} onInput={event => setCanCreate(event.currentTarget.checkValidity())} className="admin-form" aria-busy={pending}>
      {error && <p className="admin-alert error" role="alert">
        {error}
      </p>}
      <div className="admin-form-grid">
        {[{ name: "name", label: "Full name", type: "text", max: 120 }, { name: "email", label: "Email address", type: "email", max: 254 }, { name: "phone", label: "Phone number", type: "tel", max: 16 }].map(field => <div className="admin-field" key={field.name}>
          <label htmlFor={`new-${field.name}`}>
            {field.label}
          </label>
          <input
        id={`new-${field.name}`}
        name={field.name}
        type={field.type}
        maxLength={field.max}
        required
        autoComplete="off"
        pattern={field.name === "phone" ? "\\+[1-9][0-9]{7,14}" : undefined}
        placeholder={field.name === "phone" ? "+2348012345678" : undefined}
        aria-invalid={!!fields[field.name]}
        aria-describedby={field.name === "phone" ? "new-phone-help" : fields[field.name] ? `new-${field.name}-error` : undefined}
       />
          {field.name === "phone" && <small id="new-phone-help">Use international format, for example +2348012345678.{fields.phone && ` ${fields.phone}`}
          </small>}
          {fields[field.name] && field.name !== "phone" && <small className="admin-field-error" id={`new-${field.name}-error`}>
            {fields[field.name]}
          </small>}
        </div>)}
      </div>
      <p className="admin-fine-print">An invitation email is attempted by the existing backend. If delivery is disabled or fails, the account is saved and the result will say it was not sent.</p>
      <div className="admin-actions">
        <button className="admin-button" disabled={pending || !canCreate} type="submit">
          {pending ? "Creating account…" : "Create account & invite"}
        </button>
        <button className="admin-button secondary" disabled={pending} type="button" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  </section>;
}

export function AgentList({ query }: {
  query: string;
}) {
  const [result, setResult] = useState<{
    data: AgentAccount[];
    pagination: Pagination;
  } | null>(null);
  const [error, setError] = useState("");
  const [create, setCreate] = useState(false);
  const [notice, setNotice] = useState<{
    agent: AgentAccount;
    delivery: Delivery;
  } | null>(null);
  const [revision, setRevision] = useState(0);
  const params = new URLSearchParams(query);
  useEffect(() => {
    const controller = new AbortController();
    queueMicrotask(() => {
      if (!controller.signal.aborted) {
        setResult(null);
        setError("");
      }
    });
    adminRequest<{
      data: AgentAccount[];
      pagination: Pagination;
    }>(`/api/v1/admin/agents?${query}`, undefined, controller.signal).then(({ payload }) => {
      if (!controller.signal.aborted)
        setResult(payload);
    }).catch(caught => {
      if (!controller.signal.aborted)
        setError(requestMessage(caught));
    });
    return () => controller.abort();
  }, [query, revision]);
  function reload() { setResult(null); setError(""); setRevision(value => value + 1); }
  function pageHref(page: number) { const next = new URLSearchParams(query); next.set("page", String(page)); return `/admin/agents?${next}`; }
  return <>
    <div className="admin-page-heading">
      <div>
        <p className="admin-eyebrow">PEOPLE & ACCESS</p>
        <h1>Agents</h1>
        <p>Manage account access and invitation activation.</p>
      </div>
      <button
      className={`admin-button admin-create-toggle${create ? " is-open" : ""}`}
      type="button"
      aria-expanded={create}
      aria-controls="create-agent-panel"
      onClick={() => setCreate(!create)}
    >
        {create ? "× Close form" : "+ Create agent"}
      </button>
    </div>
    {notice && <div className={`admin-alert${notice.delivery === "SENT" ? "" : " warning"}`} role={notice.delivery === "SENT" ? "status" : "alert"}>
      <strong>Account created for {notice.agent.name}.</strong> {deliveryMessage(notice.delivery)} <Link href={`/admin/agents/${notice.agent.id}`}>View agent details →</Link>
    </div>}
    <div id="create-agent-panel" className={`admin-create-panel${create ? " is-open" : ""}`} aria-hidden={!create} inert={!create}>
      <div className="admin-create-panel-inner">
        <CreateAgent onCancel={() => setCreate(false)} onCreated={(agent, delivery) => { setNotice({ agent, delivery }); setCreate(false); reload(); }} />
      </div>
    </div>
    <section className="admin-card admin-roster" aria-label="Agent roster">
      <AutoFilterForm
        className="admin-filters"
        mobileFilters
        action="/admin/agents"
        query={query}
        clearClassName="admin-text-link"
      >
        <div className="admin-field">
          <label htmlFor="agent-account-status">Account status</label>
          <select name="accountStatus" id="agent-account-status" defaultValue={params.get("accountStatus") ?? ""}>
            <option value="">All accounts</option>
            <option value="ACTIVE">Active</option>
            <option value="DEACTIVATED">Deactivated</option>
          </select>
        </div>
        <div className="admin-field">
          <label htmlFor="agent-activation">Activation</label>
          <select name="activated" id="agent-activation" defaultValue={params.get("activated") ?? ""}>
            <option value="">All activation states</option>
            <option value="true">Activated</option>
            <option value="false">Not activated</option>
          </select>
        </div>
        <div className="admin-field">
          <label htmlFor="agent-sort">Sort by</label>
          <select name="sort" id="agent-sort" defaultValue={params.get("sort") ?? "created_desc"}>
            <option value="created_desc">Newest accounts</option>
            <option value="name_asc">Name A–Z</option>
          </select>
        </div>
      </AutoFilterForm>
      {error ? <div className="admin-state" role="alert">
        <h2>Could not load agents</h2>
        <p>
          {error}
        </p>
        <button className="admin-button secondary" type="button" onClick={reload}>Retry</button>
      </div> : !result ? <div className="admin-state admin-loading" role="status">Loading agent accounts…</div> : <>
        <div className="admin-table-summary">
          <span>
            {result.pagination.total.toLocaleString("en-NG")} matching {result.pagination.total === 1 ? "agent" : "agents"}
          </span>
          <button className="admin-text-link" type="button" onClick={reload}>Refresh</button>
        </div>
        {!result.data.length ? <div className="admin-state">
          <h2>No agents on this page</h2>
          <p>Create an account or adjust the filters to find agents.</p>
          {result.pagination.page > 1 && <Link href={pageHref(1)}>Return to the first page</Link>}
        </div> : <div className="admin-table-scroll" tabIndex={0} role="region" aria-label="Agent accounts table">
          <table className="admin-table">
            <thead>
              <tr>
                <th scope="col">Agent</th>
                <th scope="col">Account & activation</th>
                <th scope="col">Invitation</th>
                <th scope="col">Created</th>
                <th scope="col">Details</th>
              </tr>
            </thead>
            <tbody>
              {result.data.map(agent => <tr key={agent.id}>
                <td>
                  <Link className="admin-agent-name" href={`/admin/agents/${agent.id}`}>
                    {agent.name}
                  </Link>
                  <small>
                    {agent.email}
                  </small>
                </td>
                <td>
                  <AgentBadges agent={agent} />
                </td>
                <td>
                  {agent.invitation.status === "ACCEPTED" ? "Accepted" : agent.invitation.status === "PENDING" ? "Awaiting acceptance" : agent.invitation.status === "EXPIRED" ? "Expired" : "None"}
                </td>
                <td>
                  {new Date(agent.createdAt).toLocaleDateString("en-NG")}
                </td>
                <td>
                  <Link className="admin-text-link" href={`/admin/agents/${agent.id}`} aria-label={`View ${agent.name}`}>View →</Link>
                </td>
              </tr>)}
            </tbody>
          </table>
        </div>}
        <nav className="admin-pagination" aria-label="Agent list pages">
          <span>Page {result.pagination.page} of {Math.max(1, result.pagination.totalPages)}
          </span>
          <div>
            {result.pagination.page > 1 && <Link className="admin-button secondary" href={pageHref(result.pagination.page - 1)}>Previous</Link>}
            {result.pagination.page < result.pagination.totalPages && <Link className="admin-button secondary" href={pageHref(result.pagination.page + 1)}>Next</Link>}
          </div>
        </nav>
      </>}
    </section>
    <p className="admin-fine-print">An outstanding invitation indicates an activation link exists; it does not confirm email delivery.</p>
  </>;
}
